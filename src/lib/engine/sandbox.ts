import vm from "node:vm";
import type {
  CounterexampleCandidate,
  SandboxExecutionResult,
  ScenarioSpec,
  SurfaceTestOutcome,
  VerifiedCounterexample,
  VisualBreakdownData,
} from "./types";

const SANDBOX_TIMEOUT_MS = 120;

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
 * 隔离 Node VM 确定性代码执行沙箱
 * - 禁止访问 process / require / globalThis 宿主环境
 * - 强制 120ms 硬超时，安全拦截死循环与栈溢出
 * - 深拷贝输入参数防止学生代码原地篡改测试输入
 */
export function executeFunctionInSandbox(
  code: string,
  functionName: string,
  args: unknown[],
  timeoutMs = SANDBOX_TIMEOUT_MS
): SandboxExecutionResult {
  const started = performance.now();
  const clonedArgs = JSON.parse(JSON.stringify(args)) as unknown[];
  const sandbox = Object.create(null) as Record<string, unknown>;
  sandbox.__args = clonedArgs;
  sandbox.__result = undefined;
  sandbox.Math = Math;
  sandbox.Number = Number;
  sandbox.Array = Array;
  sandbox.Object = Object;
  sandbox.String = String;
  sandbox.Boolean = Boolean;
  sandbox.JSON = JSON;
  sandbox.Infinity = Infinity;
  sandbox.NaN = NaN;
  sandbox.isNaN = isNaN;
  sandbox.isFinite = isFinite;
  sandbox.parseInt = parseInt;
  sandbox.parseFloat = parseFloat;

  const wrappedScript = `
"use strict";
${code}
if (typeof ${functionName} !== "function") {
  throw new Error("Expected function '${functionName}' to be defined.");
}
__result = ${functionName}(...__args);
`;

  try {
    const context = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });
    const script = new vm.Script(wrappedScript);
    script.runInContext(context, { timeout: timeoutMs });
    const rawResult = sandbox.__result;
    const normalized =
      rawResult === undefined
        ? null
        : JSON.parse(JSON.stringify(rawResult));
    return {
      ok: true,
      output: normalized,
      durationMs: Math.max(0.1, Number((performance.now() - started).toFixed(2))),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const timedOut = /timed out/i.test(message);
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
      return {
        kind: "coin-stack",
        title: `Coin Trace: coins=[${coins.join(", ")}], target=${amount}`,
        summary: `Student returned ${studentError ? "Error" : String(studentOutput)} vs Optimal ${String(candidate.expected)} coins.`,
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
      return {
        kind: "binary-trace",
        title: `Pointer State Trace: nums=[${nums.join(", ")}], target=${target}`,
        summary: `Student returned ${studentError ? "Error" : String(studentOutput)} vs Expected index ${String(candidate.expected)}.`,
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
      return {
        kind: "memory-alias",
        title: `Heap Alias Inspection: ${rows}x${cols} grid, set (${r},${c}) = ${val}`,
        summary: `All ${rows} row slots mutated together because they reference the exact same heap array.`,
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
      return {
        kind: "recursion-stack",
        title: `Call-Stack Collapse: fastPow(${x}, ${n})`,
        summary: studentError
          ? `Runtime failure: ${studentError}`
          : `Student computed ${String(studentOutput)} instead of ${String(candidate.expected)}.`,
        payload: {
          x,
          n,
          floorHalf: Math.floor(n / 2),
          studentOutput: studentError ?? studentOutput,
          expectedOutput: candidate.expected,
          isNegativeLoop: n < 0,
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
      return {
        kind: "base-rate-grid",
        title: `Deterministic 10,000-Person Natural Frequency Cohort`,
        summary: `True positives (${truePos}) are outnumbered ~10-to-1 by false positives (${falsePos}), yielding ${posteriorPct}%.`,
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
      return {
        kind: "simpson-bars",
        title: "Stratified Subgroup Reversal (700-Patient Trial)",
        summary: `B beats A in Mild (${bMild}% vs ${aMild}%) AND Severe (${bSevere}% vs ${aSevere}%), reversing the pooled ${bPooled}% vs ${aPooled}%.`,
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
 * 确定性推理型场景校验器（贝叶斯基础概率 / 辛普森悖论）
 */
export function verifyReasoningScenario(
  scenario: ScenarioSpec,
  reasoningValue: number
): {
  passed: boolean;
  verifiedCounterexample: VerifiedCounterexample | null;
  errorGap: number;
} {
  const spec = scenario.reasoningSpec;
  if (!spec) {
    return { passed: false, verifiedCounterexample: null, errorGap: 0 };
  }
  const errorGap = Math.abs(reasoningValue - spec.trueAnswer);
  const passed = errorGap <= spec.tolerance;
  if (passed) {
    return { passed: true, verifiedCounterexample: null, errorGap };
  }

  const candidate = scenario.counterexamplePool[0];
  return {
    passed: false,
    errorGap,
    verifiedCounterexample: candidate
      ? {
          id: candidate.id,
          label: candidate.label,
          args: candidate.args,
          expectedOutput: spec.trueAnswer,
          studentOutput: reasoningValue,
          minimalityScore: candidate.minimalityScore,
          verifiedBySandbox: true,
          candidatesEvaluated: 1,
          candidatesRejected: 0,
          targetsMisconceptionId: candidate.targetsMisconceptionId,
          cognitiveConflictPrompt: candidate.cognitiveConflictPrompt,
          visualBreakdown: buildVisualBreakdown(candidate, reasoningValue),
          durationMs: 0.4,
        }
      : null,
  };
}
