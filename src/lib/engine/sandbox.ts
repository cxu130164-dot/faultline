import vm from "node:vm";
import type {
  CounterexampleCandidate,
  SandboxExecutionResult,
  ScenarioSpec,
  SurfaceTestOutcome,
  TraceStepFrame,
  VerifiedCounterexample,
  VisualBreakdownData,
} from "./types";

const SANDBOX_TIMEOUT_MS = 120;
const MAX_SANDBOX_CODE_CHARS = 16_000;
const MAX_SANDBOX_OUTPUT_CHARS = 32_768;
export const VALID_FUNCTION_NAME_RE = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;

/**
 * 严格深度等价比较（支持数组、嵌套矩阵、浮点数容差与原始值）
 */
export function deepEqual(a: unknown, b: unknown, floatEps = 1e-4): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    return Math.abs(a - b) <= floatEps;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx], floatEps));
  }
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    return ka.every((k) =>
      deepEqual(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
        floatEps
      )
    );
  }
  return false;
}

/**
 * 零宿主对象引用的隔离 Node VM 确定性代码执行沙箱：
 * - 使用完全空白的 Object.create(null) 上下文，绝不注入任何宿主 realm 对象/构造函数/原型
 * - 关闭 codeGeneration.strings 与 wasm，切断 VM 内建 Function / eval 动态代码生成
 * - 输入参数与输出结果均以纯原始 JSON 字符串跨边界传递，且结果序列化与异常提取全部纳入 timeout 保护内，
 *   防止恶意 getter 在宿主侧阻塞事件循环
 * - 校验合法函数标识符、代码长度上限与输出序列化大小上限
 * （注：若用于多租户高对抗生产环境，建议外层叠加独立 OS 进程 / 容器隔离）
 */
export function executeFunctionInSandbox(
  code: string,
  functionName: string,
  args: unknown[],
  timeoutMs = SANDBOX_TIMEOUT_MS
): SandboxExecutionResult {
  const started = performance.now();
  if (!VALID_FUNCTION_NAME_RE.test(functionName)) {
    return {
      ok: false,
      error: "Invalid function name identifier.",
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  }
  if (code.length > MAX_SANDBOX_CODE_CHARS) {
    return {
      ok: false,
      error: `Code exceeds maximum allowed length (${MAX_SANDBOX_CODE_CHARS} characters).`,
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  }

  let argsJson: string;
  try {
    argsJson = JSON.stringify(args);
  } catch {
    return {
      ok: false,
      error: "Input arguments are not JSON-serializable.",
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  }

  const safeLiteralArgsJson = JSON.stringify(argsJson)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

  const wrappedScript = `
"use strict";
(function (__rawArgsJson) {
  const __jsonParse = JSON.parse;
  const __jsonStringify = JSON.stringify;
  const __toStr = String;
  try {
${code}
    if (typeof ${functionName} !== "function") {
      return "E:Expected function '${functionName}' to be defined.";
    }
    const __parsedArgs = __jsonParse(__rawArgsJson);
    const __res = ${functionName}(...__parsedArgs);
    if (__res === undefined) {
      return "U:";
    }
    const __ser = __jsonStringify(__res);
    if (typeof __ser !== "string") {
      return "U:";
    }
    if (__ser.length > ${MAX_SANDBOX_OUTPUT_CHARS}) {
      return "E:Sandbox output exceeded maximum serialized size (${MAX_SANDBOX_OUTPUT_CHARS} bytes).";
    }
    return "O:" + __ser;
  } catch (e) {
    try {
      if (e && typeof e === "object" && typeof e.message === "string") {
        return "E:" + __toStr(e.message).slice(0, 300);
      }
      return "E:" + __toStr(e).slice(0, 300);
    } catch (_inner) {
      return "E:Sandbox threw a non-serializable exception.";
    }
  }
})(${safeLiteralArgsJson});
`;

  try {
    const context = vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    const script = new vm.Script(wrappedScript);
    const rawOutcome: unknown = script.runInContext(context, { timeout: timeoutMs });
    if (typeof rawOutcome !== "string") {
      return {
        ok: false,
        error: "Sandbox produced an invalid non-string envelope.",
        durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
      };
    }
    if (rawOutcome.startsWith("E:")) {
      return {
        ok: false,
        error: rawOutcome.slice(2),
        durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
      };
    }
    if (rawOutcome === "U:") {
      return {
        ok: true,
        output: null,
        durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
      };
    }
    if (rawOutcome.startsWith("O:")) {
      return {
        ok: true,
        output: JSON.parse(rawOutcome.slice(2)),
        durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
      };
    }
    return {
      ok: false,
      error: "Unexpected sandbox envelope.",
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  } catch (err) {
    // 仅通过属性描述符安全读取纯数据属性 message/code，绝不触发跨 realm 不可信对象 getter
    const readOwnStringProp = (obj: unknown, key: string): string | undefined => {
      if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return undefined;
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (desc && "value" in desc && typeof desc.value === "string") {
        return desc.value;
      }
      return undefined;
    };
    const codeProp = readOwnStringProp(err, "code");
    const msgProp = readOwnStringProp(err, "message");
    const message = msgProp ?? "Sandbox execution terminated abnormally";
    const timedOut =
      codeProp === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(message);
    return {
      ok: false,
      error: timedOut
        ? `Execution timed out after ${timeoutMs}ms (likely infinite loop)`
        : message,
      timedOut,
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  }
}

/**
 * 运行场景的表面测试用例（用于揭示“表面全绿、实则伪掌握”的 Right-Answer Illusion）
 */
export function runSurfaceTests(
  scenario: ScenarioSpec,
  studentCode: string
): SurfaceTestOutcome[] {
  if (scenario.mode !== "code" || !scenario.functionName || !scenario.surfaceTests) {
    return [];
  }
  return scenario.surfaceTests.map((tc) => {
    const res = executeFunctionInSandbox(studentCode, scenario.functionName!, tc.args);
    const passed = res.ok && deepEqual(res.output, tc.expected);
    return {
      id: tc.id,
      label: tc.label,
      passed,
      actual: res.ok ? res.output : `ERROR: ${res.error}`,
      expected: tc.expected,
      error: res.error,
    };
  });
}

/**
 * 为前端可视化组件生成确定性反例拆解数据
 */
export function buildVisualBreakdown(
  candidate: CounterexampleCandidate,
  studentOutput: unknown,
  studentError?: string
): VisualBreakdownData {
  switch (candidate.visualKind) {
    case "coin-stack": {
      const [coins, amount] = candidate.args as [number[], number];
      // 确定性计算贪心拿法与最优 DP 拿法，用于左右可视化堆叠对比
      const sorted = [...coins].sort((a, b) => b - a);
      let rem = amount;
      const greedyPicks: number[] = [];
      for (const c of sorted) {
        while (rem >= c) {
          rem -= c;
          greedyPicks.push(c);
        }
      }
      const dp: number[] = Array(amount + 1).fill(Infinity);
      const prev: number[] = Array(amount + 1).fill(-1);
      dp[0] = 0;
      for (let t = 1; t <= amount; t++) {
        for (const c of coins) {
          if (t >= c && dp[t - c] + 1 < dp[t]) {
            dp[t] = dp[t - c] + 1;
            prev[t] = c;
          }
        }
      }
      const optimalPicks: number[] = [];
      if (dp[amount] !== Infinity) {
        let cur = amount;
        while (cur > 0 && prev[cur] !== -1) {
          optimalPicks.push(prev[cur]);
          cur -= prev[cur];
        }
      }
      const coinFrames: TraceStepFrame[] = [];
      let gSum = 0;
      let oSum = 0;
      const maxCoinSteps = Math.max(greedyPicks.length, optimalPicks.length);
      for (let idx = 0; idx < maxCoinSteps; idx++) {
        const gp = greedyPicks[idx];
        const op = optimalPicks[idx];
        if (gp !== undefined) gSum += gp;
        if (op !== undefined) oSum += op;
        coinFrames.push({
          step: idx + 1,
          label: `Pick #${idx + 1}`,
          stateSummary: `Target = ${amount} | Coins = [${coins.join(", ")}]`,
          studentValue:
            gp !== undefined
              ? `Took ${gp} (sum=${gSum}, rem=${amount - gSum})`
              : `Exhausted (${greedyPicks.length} coins, rem=${rem})`,
          expectedValue:
            op !== undefined
              ? `Took ${op} (sum=${oSum}, rem=${amount - oSum})`
              : `Done in ${optimalPicks.length} coins!`,
          diverged: gp !== op || (idx === maxCoinSteps - 1 && (rem > 0 || greedyPicks.length !== optimalPicks.length)),
          note:
            idx === 0 && gp !== op
              ? `Irreversible greedy choice: grabbing largest coin ${gp} locks out optimal combination [${optimalPicks.join(" + ")}].`
              : idx === maxCoinSteps - 1
                ? rem > 0
                  ? `Greedy gets trapped with unpayable remainder ${rem}, falsely returning -1.`
                  : `Greedy finishes with ${greedyPicks.length} coins vs optimal ${optimalPicks.length}.`
                : `Remaining gap narrows: greedy rem=${amount - gSum}, optimal rem=${amount - oSum}.`,
        });
      }
      return {
        kind: "coin-stack",
        title: `Coin Trace: coins=[${coins.join(", ")}], target=${amount}`,
        summary: `Student returned ${studentError ? "Error" : String(studentOutput)} vs Optimal ${String(candidate.expected)} coins.`,
        traceFrames: coinFrames,
        payload: {
          coins,
          amount,
          greedyPicks,
          greedyRemainder: rem,
          optimalPicks,
          studentOutput,
          expectedOutput: candidate.expected,
        },
      };
    }
    case "binary-trace": {
      const [nums, target] = candidate.args as [number[], number];
      const traceSteps: { left: number; right: number; mid: number; valueAtMid: number | null; note: string }[] = [];
      let l = 0;
      let r = nums.length - 1;
      for (let i = 0; i < 6 && l <= r; i++) {
        const m = Math.floor((l + r) / 2);
        const rawMid = (l + r) / 2;
        traceSteps.push({
          left: l,
          right: r,
          mid: m,
          valueAtMid: nums[m] ?? null,
          note:
            l === r
              ? "Closed interval holds 1 final candidate (l === r)"
              : rawMid !== m
                ? `Unfloored midpoint would be ${rawMid} (undefined slot)`
                : `Inspecting nums[${m}] = ${nums[m]}`,
        });
        if (nums[m] === target) break;
        if (nums[m] < target) l = m + 1;
        else r = m - 1;
      }
      const bsFrames: TraceStepFrame[] = traceSteps.map((st, idx) => {
        const rawMid = (st.left + st.right) / 2;
        const isFloatBug = rawMid !== st.mid && candidate.targetsMisconceptionId === "m-bs-unfloored-mid";
        const isClosedBug = st.left === st.right && candidate.targetsMisconceptionId === "m-bs-closed-strict-lt";
        return {
          step: idx + 1,
          label: `Iteration #${idx + 1} [L=${st.left}, R=${st.right}]`,
          stateSummary: `Search window nums[${st.left}..${st.right}] for target=${target}`,
          studentValue: isClosedBug
            ? `Loop exits! (left < right is ${st.left} < ${st.right} = false) -> returns -1`
            : isFloatBug
              ? `mid = (${st.left}+${st.right})/2 = ${rawMid} -> nums[${rawMid}] = undefined`
              : `mid=${st.mid}, nums[${st.mid}]=${st.valueAtMid}`,
          expectedValue: `mid=${st.mid}, nums[${st.mid}]=${st.valueAtMid}${st.valueAtMid === target ? " -> FOUND!" : ""}`,
          diverged: isClosedBug || isFloatBug,
          note: isClosedBug
            ? "Divergence point: closed interval [L, R] still holds 1 unchecked element when L === R."
            : isFloatBug
              ? `Divergence point: JS division yields fractional index ${rawMid}, which reads undefined.`
              : st.note,
        };
      });
      return {
        kind: "binary-trace",
        title: `Pointer State Trace: nums=[${nums.join(", ")}], target=${target}`,
        summary: `Student returned ${studentError ? "Error" : String(studentOutput)} vs Expected index ${String(candidate.expected)}.`,
        traceFrames: bsFrames,
        payload: {
          nums,
          target,
          traceSteps,
          studentOutput,
          expectedOutput: candidate.expected,
        },
      };
    }
    case "memory-alias": {
      const [rows, cols, r, c, val] = candidate.args as [number, number, number, number, number];
      const aliasFrames: TraceStepFrame[] = [
        {
          step: 1,
          label: "Allocate Inner Array",
          stateSummary: `Evaluate argument Array(${cols}).fill(0) ONCE`,
          studentValue: `Heap #0x1A = [${Array(cols).fill(0).join(", ")}]`,
          expectedValue: `Factory callback deferred per row`,
          diverged: false,
          note: "Function arguments are evaluated eagerly before `.fill()` starts.",
        },
        {
          step: 2,
          label: "Fill Outer Row Slots",
          stateSummary: `Populate ${rows} outer slots of grid`,
          studentValue: `grid = [#0x1A, #0x1A${rows > 2 ? ", ..." : ""}] (aliased)`,
          expectedValue: `grid = [#0x1A, #0x2B${rows > 2 ? ", ..." : ""}] (distinct)`,
          diverged: true,
          note: "Divergence point: `.fill()` copies the exact same heap pointer into every row slot.",
        },
        {
          step: 3,
          label: `Mutate grid[${r}][${c}] = ${val}`,
          stateSummary: `Write single cell (${r}, ${c}) <- ${val}`,
          studentValue: JSON.stringify(studentOutput),
          expectedValue: JSON.stringify(candidate.expected),
          diverged: true,
          note: `Writing via grid[${r}] mutates #0x1A, visibly corrupting all ${rows} rows simultaneously.`,
        },
      ];
      return {
        kind: "memory-alias",
        title: `Heap Alias Inspection: ${rows}x${cols} grid, set (${r},${c}) = ${val}`,
        summary: `All ${rows} row slots mutated together because they reference the exact same heap array.`,
        traceFrames: aliasFrames,
        payload: {
          rows,
          cols,
          targetRow: r,
          targetCol: c,
          val,
          studentGrid: studentOutput,
          expectedGrid: candidate.expected,
        },
      };
    }
    case "recursion-stack": {
      const [x, n] = candidate.args as [number, number];
      const isNegativeLoop = n < 0;
      const floorHalf = Math.floor(n / 2);
      const recFrames: TraceStepFrame[] = isNegativeLoop
        ? [
            {
              step: 1,
              label: `Call fastPow(${x}, ${n})`,
              stateSummary: `Base cases n===0 / n===1 skipped; no n < 0 guard`,
              studentValue: `Recurses to Math.floor(${n} / 2) = ${floorHalf}`,
              expectedValue: `Guard n < 0 -> compute 1 / fastPow(${x}, ${-n})`,
              diverged: true,
              note: "Divergence point: Math.floor(-1 / 2) rounds toward -Infinity, returning -1 again.",
            },
            {
              step: 2,
              label: `Call fastPow(${x}, ${floorHalf})`,
              stateSummary: "Stack depth grows with identical argument",
              studentValue: `Infinite recursion -> ${studentError ?? "RangeError / Timeout"}`,
              expectedValue: `Terminates cleanly with ${String(candidate.expected)}`,
              diverged: true,
              note: "Without a negative-exponent guard, negative odd halving hits a fixed point at -1.",
            },
          ]
        : [
            {
              step: 1,
              label: `Call fastPow(${x}, ${n})`,
              stateSummary: `Split exponent n=${n} -> floor(${n}/2) = ${floorHalf}`,
              studentValue: `half = fastPow(${x}, ${floorHalf}) = ${Math.pow(x, floorHalf)}`,
              expectedValue: `half = ${Math.pow(x, floorHalf)}, parity = odd (needs * ${x})`,
              diverged: false,
              note: `Integer halving drops remainder 1 because ${n} = 2 * ${floorHalf} + 1.`,
            },
            {
              step: 2,
              label: "Combine Subproblem",
              stateSummary: `Return value for fastPow(${x}, ${n})`,
              studentValue: `half * half = ${String(studentOutput)} (lost factor x=${x})`,
              expectedValue: `half * half * ${x} = ${String(candidate.expected)}`,
              diverged: true,
              note: "Divergence point: squaring `half` alone computes x^(2*floor(n/2)), missing the extra factor x.",
            },
          ];
      return {
        kind: "recursion-stack",
        title: `Call-Stack Collapse: fastPow(${x}, ${n})`,
        summary: studentError
          ? `Runtime failure: ${studentError}`
          : `Student computed ${String(studentOutput)} instead of ${String(candidate.expected)}.`,
        traceFrames: recFrames,
        payload: {
          x,
          n,
          floorHalf,
          studentOutput: studentError ?? studentOutput,
          expectedOutput: candidate.expected,
          isNegativeLoop,
        },
      };
    }
    case "float-precision": {
      const [prices, budget] = candidate.args as [number[], number];
      let runningFloat = 0;
      let runningCents = 0;
      const stepRows: {
        index: number;
        item: number;
        floatSum: number;
        exactDecimal: number;
        drift: number;
      }[] = [];
      const floatFrames: TraceStepFrame[] = [];
      prices.forEach((p, idx) => {
        runningFloat += p;
        runningCents += Math.round(p * 100);
        const exactDecimal = Number((runningCents / 100).toFixed(2));
        const drift = Number((runningFloat - exactDecimal).toExponential(3));
        stepRows.push({
          index: idx + 1,
          item: p,
          floatSum: runningFloat,
          exactDecimal,
          drift,
        });
        const hasDrift = runningFloat !== exactDecimal;
        floatFrames.push({
          step: idx + 1,
          label: `Add item #${idx + 1} (+${p})`,
          stateSummary: `Running total after prices[0..${idx}]`,
          studentValue: `total = ${String(runningFloat)}`,
          expectedValue: `exact = ${exactDecimal.toFixed(2)}`,
          diverged: hasDrift,
          note: hasDrift
            ? `Divergence point: binary64 cannot represent ${p} exactly; accumulated drift = ${drift}.`
            : `IEEE-754 representation still hides rounding error until base-10 carry accumulates.`,
        });
      });
      floatFrames.push({
        step: prices.length + 1,
        label: `Compare total === ${budget}`,
        stateSummary: `Strict equality vs tolerance |total - ${budget}| < 1e-9`,
        studentValue: `${String(runningFloat)} === ${budget} -> ${String(studentOutput)}`,
        expectedValue: `|${(runningFloat - budget).toExponential(2)}| < 1e-9 -> ${String(candidate.expected)}`,
        diverged: true,
        note: `A ${Math.abs(runningFloat - budget).toExponential(2)} ULP drift flips exact \`===\` from true to false.`,
      });
      return {
        kind: "float-precision",
        title: `IEEE-754 Binary64 Drift: prices=[${prices.join(", ")}], budget=${budget}`,
        summary: `Binary64 accumulated ${String(runningFloat)} instead of exact ${budget} (drift ${(runningFloat - budget).toExponential(2)}).`,
        traceFrames: floatFrames,
        payload: {
          prices,
          budget,
          actualFloatSum: runningFloat,
          drift: runningFloat - budget,
          stepRows,
          studentOutput,
          expectedOutput: candidate.expected,
        },
      };
    }
    case "closure-scope": {
      const [values] = candidate.args as [number[]];
      const finalValue = values[values.length - 1];
      const closureFrames: TraceStepFrame[] = values.map((v, idx) => ({
        step: idx + 1,
        label: `Iteration i=${idx} (push callback #${idx})`,
        stateSummary: `Shared function-scope slot vs per-iteration block frame`,
        studentValue: `Shared var slot overwritten -> ${v} (cb[0..${idx}] all point here!)`,
        expectedValue: `Block frame #${idx} frozen -> ${v}`,
        diverged: idx > 0,
        note:
          idx === 0
            ? `First iteration writes ${v} into the single function-scoped \`var\` slot; bug is still invisible.`
            : `Divergence point: iteration ${idx} overwrites the SAME \`var\` binding with ${v}, clobbering earlier callbacks.`,
      }));
      closureFrames.push({
        step: values.length + 1,
        label: "Invoke callbacks.map(fn => fn())",
        stateSummary: "Deferred callbacks execute AFTER loop finishes",
        studentValue: JSON.stringify(studentOutput),
        expectedValue: JSON.stringify(candidate.expected),
        diverged: true,
        note: `Every callback reads the post-loop \`var\` state (${finalValue} / i=${values.length}) instead of its own iteration value.`,
      });
      return {
        kind: "closure-scope",
        title: `Lexical Binding Trace: values=[${values.join(", ")}]`,
        summary: `Deferred closures shared one hoisted \`var\` slot, producing ${JSON.stringify(studentOutput)} instead of ${JSON.stringify(candidate.expected)}.`,
        traceFrames: closureFrames,
        payload: {
          values,
          finalLoopIndex: values.length,
          finalSlotValue: finalValue,
          studentOutput,
          expectedOutput: candidate.expected,
        },
      };
    }
    case "base-rate-grid": {
      const params = candidate.args[0] as {
        population: number;
        prevalence: number;
        sensitivity: number;
        specificity: number;
      };
      const sick = params.population * params.prevalence;
      const healthy = params.population - sick;
      const truePos = Number((sick * params.sensitivity).toFixed(1));
      const falseNeg = Number((sick - truePos).toFixed(1));
      const falsePos = Number((healthy * (1 - params.specificity)).toFixed(1));
      const trueNeg = Number((healthy - falsePos).toFixed(1));
      const posteriorPct = Number(((truePos / (truePos + falsePos)) * 100).toFixed(2));
      const baseRateFrames: TraceStepFrame[] = [
        {
          step: 1,
          label: "Split 10,000 Population by Base Rate",
          stateSummary: `Prevalence = ${(params.prevalence * 100).toFixed(1)}%`,
          studentValue: "Treats sick & healthy pools as equally likely",
          expectedValue: `${sick} sick vs ${healthy.toLocaleString()} healthy`,
          diverged: true,
          note: "Divergence point: healthy individuals outnumber sick individuals 999 to 1.",
        },
        {
          step: 2,
          label: "Apply Test Sensitivity & False-Positive Rate",
          stateSummary: `99% sensitivity on ${sick} sick; 1% false-positive on ${healthy} healthy`,
          studentValue: `Focuses only on P(+|Sick) = 99%`,
          expectedValue: `${truePos} true positives vs ${falsePos} false positives`,
          diverged: true,
          note: `1% of ${healthy} healthy people generates ~${falsePos} false alarms — 10x more than true cases!`,
        },
        {
          step: 3,
          label: "Compute P(Sick | +)",
          stateSummary: `True Positives / All Positives = ${truePos} / (${truePos} + ${falsePos})`,
          studentValue: `${String(studentOutput)}% (Confused P(+|Sick) with P(Sick|+))`,
          expectedValue: `${posteriorPct}%`,
          diverged: true,
          note: "Bayes' rule shows over 90% of positive tests in a rare-disease screen are false alarms.",
        },
      ];
      return {
        kind: "base-rate-grid",
        title: `Deterministic 10,000-Person Natural Frequency Cohort`,
        summary: `True positives (${truePos}) are outnumbered ~10-to-1 by false positives (${falsePos}), yielding ${posteriorPct}%.`,
        traceFrames: baseRateFrames,
        payload: {
          population: params.population,
          sick,
          healthy,
          truePos,
          falseNeg,
          falsePos,
          trueNeg,
          posteriorPct,
          studentEstimate: studentOutput,
        },
      };
    }
    case "simpson-bars": {
      const data = candidate.args[0] as {
        treatmentA: { mildWins: number; mildTotal: number; severeWins: number; severeTotal: number };
        treatmentB: { mildWins: number; mildTotal: number; severeWins: number; severeTotal: number };
      };
      const aMild = Number(((data.treatmentA.mildWins / data.treatmentA.mildTotal) * 100).toFixed(1));
      const aSevere = Number(((data.treatmentA.severeWins / data.treatmentA.severeTotal) * 100).toFixed(1));
      const aPooled = Number(
        (
          ((data.treatmentA.mildWins + data.treatmentA.severeWins) /
            (data.treatmentA.mildTotal + data.treatmentA.severeTotal)) *
          100
        ).toFixed(1)
      );
      const bMild = Number(((data.treatmentB.mildWins / data.treatmentB.mildTotal) * 100).toFixed(1));
      const bSevere = Number(((data.treatmentB.severeWins / data.treatmentB.severeTotal) * 100).toFixed(1));
      const bPooled = Number(
        (
          ((data.treatmentB.mildWins + data.treatmentB.severeWins) /
            (data.treatmentB.mildTotal + data.treatmentB.severeTotal)) *
          100
        ).toFixed(1)
      );
      const bReweightedToA = Number(
        (
          ((data.treatmentA.mildTotal * (bMild / 100) +
            data.treatmentA.severeTotal * (bSevere / 100)) /
            (data.treatmentA.mildTotal + data.treatmentA.severeTotal)) *
          100
        ).toFixed(1)
      );
      const simpsonFrames: TraceStepFrame[] = [
        {
          step: 1,
          label: "Inspect Pooled Aggregate",
          stateSummary: "Unstratified 350 vs 350 patient totals",
          studentValue: `A (${aPooled}%) > B (${bPooled}%) -> picks A`,
          expectedValue: "Check confounder (case severity mix) before concluding",
          diverged: false,
          note: "Surface aggregate makes Treatment A appear superior by 6 percentage points.",
        },
        {
          step: 2,
          label: "Stratify by Confounder (Severity)",
          stateSummary: "Compare A vs B within Mild and Severe separately",
          studentValue: "Assumes pooled order preserves subgroup order",
          expectedValue: `Mild: B ${bMild}% > A ${aMild}% | Severe: B ${bSevere}% > A ${aSevere}%`,
          diverged: true,
          note: "Divergence point: Treatment B wins BOTH subgroups, yet received 300 Severe vs only 50 Mild cases.",
        },
        {
          step: 3,
          label: "Standardize to Equal Patient Mix",
          stateSummary: "Apply B's rates onto A's 300 Mild / 50 Severe mix",
          studentValue: `${String(studentOutput)}% (Confounded aggregate)`,
          expectedValue: `${bReweightedToA}% (Adjusted Treatment B rate)`,
          diverged: true,
          note: "Adjusting for severity confounding reverses the decision completely in favor of B.",
        },
      ];
      return {
        kind: "simpson-bars",
        title: "Stratified Subgroup Reversal (700-Patient Trial)",
        summary: `B beats A in Mild (${bMild}% vs ${aMild}%) AND Severe (${bSevere}% vs ${aSevere}%), reversing the pooled ${bPooled}% vs ${aPooled}%.`,
        traceFrames: simpsonFrames,
        payload: {
          aMild,
          aSevere,
          aPooled,
          bMild,
          bSevere,
          bPooled,
          bReweightedToA,
          aMildN: data.treatmentA.mildTotal,
          aSevereN: data.treatmentA.severeTotal,
          bMildN: data.treatmentB.mildTotal,
          bSevereN: data.treatmentB.severeTotal,
          studentEstimate: studentOutput,
        },
      };
    }
    default:
      return {
        kind: "generic-diff",
        title: candidate.label,
        summary: `Actual ${String(studentOutput)} vs Expected ${String(candidate.expected)}`,
        traceFrames: [
          {
            step: 1,
            label: "Differential Sandbox Execution",
            stateSummary: `Args: ${JSON.stringify(candidate.args)}`,
            studentValue: String(studentOutput),
            expectedValue: String(candidate.expected),
            diverged: true,
            note: "Output diverged from reference oracle.",
          },
        ],
        payload: {
          args: candidate.args,
          studentOutput,
          expectedOutput: candidate.expected,
        },
      };
  }
}

/**
 * 确定性差分反例验证引擎：
 * 遍历候选反例池，逐一在隔离沙箱中同时运行学生代码与参考权威实现，
 * 剔除不能触发分歧的无效输入，返回最小性得分最高的实测失败反例。
 */
export function findAndVerifyMinimalCounterexample(
  scenario: ScenarioSpec,
  studentCode: string,
  preferredMisconceptionId?: string | null
): {
  verified: VerifiedCounterexample | null;
  evaluatedCount: number;
  rejectedCount: number;
  failingMisconceptionIds: string[];
} {
  if (scenario.mode !== "code" || !scenario.functionName || !scenario.referenceSolutionCode) {
    return {
      verified: null,
      evaluatedCount: 0,
      rejectedCount: 0,
      failingMisconceptionIds: [],
    };
  }

  const started = performance.now();
  // 按偏好误区与最小性得分降序排列候选反例，确保优先找到最精简的认知冲突反例
  const ordered = [...scenario.counterexamplePool].sort((a, b) => {
    const prefA = preferredMisconceptionId && a.targetsMisconceptionId === preferredMisconceptionId ? 0.15 : 0;
    const prefB = preferredMisconceptionId && b.targetsMisconceptionId === preferredMisconceptionId ? 0.15 : 0;
    return b.minimalityScore + prefB - (a.minimalityScore + prefA);
  });

  let evaluatedCount = 0;
  let rejectedCount = 0;
  const failingMisconceptionIds: string[] = [];
  let winner: VerifiedCounterexample | null = null;

  for (const candidate of ordered) {
    evaluatedCount += 1;
    const refRes = executeFunctionInSandbox(
      scenario.referenceSolutionCode,
      scenario.functionName,
      candidate.args
    );
    const stuRes = executeFunctionInSandbox(
      studentCode,
      scenario.functionName,
      candidate.args
    );
    const expected = refRes.ok ? refRes.output : candidate.expected;
    const diverged = !stuRes.ok || !deepEqual(stuRes.output, expected);

    if (!diverged) {
      rejectedCount += 1;
      continue;
    }

    failingMisconceptionIds.push(candidate.targetsMisconceptionId);
    if (!winner) {
      winner = {
        id: candidate.id,
        label: candidate.label,
        args: candidate.args,
        expectedOutput: expected,
        studentOutput: stuRes.ok ? stuRes.output : null,
        studentError: stuRes.error,
        minimalityScore: candidate.minimalityScore,
        verifiedBySandbox: true,
        verificationMethod: "vm-sandbox",
        candidatesEvaluated: evaluatedCount,
        candidatesRejected: rejectedCount,
        targetsMisconceptionId: candidate.targetsMisconceptionId,
        cognitiveConflictPrompt: candidate.cognitiveConflictPrompt,
        visualBreakdown: buildVisualBreakdown(candidate, stuRes.output, stuRes.error),
        durationMs: Math.max(0.2, Number((performance.now() - started).toFixed(2))),
      };
    }
  }

  if (winner) {
    winner.candidatesEvaluated = evaluatedCount;
    winner.candidatesRejected = rejectedCount;
  }

  return {
    verified: winner,
    evaluatedCount,
    rejectedCount,
    failingMisconceptionIds,
  };
}

/**
 * 确定性推理型场景数学校验器（贝叶斯基础概率 / 辛普森悖论）：
 * 实时依据场景结构化参数重算理论真值，明确标记为 deterministic-math（而非 vm-sandbox）。
 */
export function verifyReasoningScenario(
  scenario: ScenarioSpec,
  reasoningValue: number
): {
  passed: boolean;
  verifiedCounterexample: VerifiedCounterexample | null;
  errorGap: number;
} {
  const started = performance.now();
  const spec = scenario.reasoningSpec;
  if (!spec) {
    return { passed: false, verifiedCounterexample: null, errorGap: 0 };
  }

  const candidate = scenario.counterexamplePool[0];
  let computedTruth = spec.trueAnswer;
  if (candidate?.visualKind === "base-rate-grid") {
    const p = candidate.args[0] as {
      population: number;
      prevalence: number;
      sensitivity: number;
      specificity: number;
    };
    const sick = p.population * p.prevalence;
    const healthy = p.population - sick;
    const tp = sick * p.sensitivity;
    const fp = healthy * (1 - p.specificity);
    computedTruth = Number(((tp / (tp + fp)) * 100).toFixed(2));
  } else if (candidate?.visualKind === "simpson-bars") {
    const d = candidate.args[0] as {
      treatmentA: { mildWins: number; mildTotal: number; severeWins: number; severeTotal: number };
      treatmentB: { mildWins: number; mildTotal: number; severeWins: number; severeTotal: number };
    };
    const bMildRate = d.treatmentB.mildWins / d.treatmentB.mildTotal;
    const bSevereRate = d.treatmentB.severeWins / d.treatmentB.severeTotal;
    computedTruth = Number(
      (
        ((d.treatmentA.mildTotal * bMildRate + d.treatmentA.severeTotal * bSevereRate) /
          (d.treatmentA.mildTotal + d.treatmentA.severeTotal)) *
        100
      ).toFixed(1)
    );
  }

  const errorGap = Math.abs(reasoningValue - computedTruth);
  const passed = errorGap <= spec.tolerance;
  if (passed) {
    return { passed: true, verifiedCounterexample: null, errorGap };
  }

  return {
    passed: false,
    errorGap,
    verifiedCounterexample: candidate
      ? {
          id: candidate.id,
          label: candidate.label,
          args: candidate.args,
          expectedOutput: computedTruth,
          studentOutput: reasoningValue,
          minimalityScore: candidate.minimalityScore,
          verifiedBySandbox: false,
          verificationMethod: "deterministic-math",
          candidatesEvaluated: 1,
          candidatesRejected: 0,
          targetsMisconceptionId: candidate.targetsMisconceptionId,
          cognitiveConflictPrompt: candidate.cognitiveConflictPrompt,
          visualBreakdown: buildVisualBreakdown(candidate, reasoningValue),
          durationMs: Math.max(0.2, Number((performance.now() - started).toFixed(2))),
        }
      : null,
  };
}
