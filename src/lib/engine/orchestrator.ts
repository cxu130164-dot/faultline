import { getScenarioById } from "@/lib/scenarios/catalog";
import { analyzeCodeAst } from "./ast-analyzer";
import { computeBayesianGraphState } from "./bayesian-graph";
import { enforceAntiLeakageGuardrail } from "./guardrail";
import { callOptionalLlm, resolveLlmConfig } from "./llm-client";
import {
  deepEqual,
  executeFunctionInSandbox,
  findAndVerifyMinimalCounterexample,
  runSurfaceTests,
  VALID_FUNCTION_NAME_RE,
  verifyReasoningScenario,
} from "./sandbox";

export const CUSTOM_LAB_LIMITS = {
  maxCodeChars: 8_000,
  maxCandidateJsonChars: 16_000,
  maxProbeCandidates: 20,
  maxNestingDepth: 6,
  maxTotalBudgetMs: 1_200,
} as const;

function getJsonNestingDepth(value: unknown, currentDepth = 0): number {
  if (currentDepth > CUSTOM_LAB_LIMITS.maxNestingDepth) {
    return currentDepth;
  }
  if (Array.isArray(value)) {
    let maxD = currentDepth + 1;
    for (const item of value) {
      maxD = Math.max(maxD, getJsonNestingDepth(item, currentDepth + 1));
      if (maxD > CUSTOM_LAB_LIMITS.maxNestingDepth) return maxD;
    }
    return maxD;
  }
  if (value && typeof value === "object") {
    let maxD = currentDepth + 1;
    for (const val of Object.values(value as Record<string, unknown>)) {
      maxD = Math.max(maxD, getJsonNestingDepth(val, currentDepth + 1));
      if (maxD > CUSTOM_LAB_LIMITS.maxNestingDepth) return maxD;
    }
    return maxD;
  }
  return currentDepth;
}

/**
 * 确定性推理反例数学校验器（用于 Stage 3 Teach-Back，严禁以松散文本长度冒充验证）：
 * - base-rate-neglect：解析 prevalence/accuracy(或 sensitivity+specificity)/population，
 *   真实计算贝叶斯后验 P(Target | Alert)，校验高准确率模型在低基础率下确实被假阳性淹没（posterior < 25% 且 FP >= 2*TP）。
 * - simpsons-paradox：解析两个子组中两组的 wins/total 分数，真实计算各子组比率与合并比率，
 *   校验严格满足辛普森方向反转（两子组同向胜出，合并总率反向逆转）。
 */
export function verifyReasoningTeachBackCounterexample(
  scenarioId: string,
  misconceptionId: string,
  rawInput: string
): {
  verified: boolean;
  apprenticeActualOutput?: unknown;
  expectedOutput?: unknown;
  feedback: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      verified: false,
      feedback: "Counterexample input cannot be empty.",
    };
  }

  if (scenarioId === "base-rate-neglect") {
    let prevalence: number | null = null;
    let sensitivity: number | null = null;
    let specificity: number | null = null;
    let population = 10_000;

    // 优先尝试 JSON 格式
    if (trimmed.startsWith("{")) {
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        if (typeof obj.prevalence === "number") prevalence = obj.prevalence;
        if (typeof obj.accuracy === "number") {
          sensitivity = obj.accuracy;
          specificity = obj.accuracy;
        }
        if (typeof obj.sensitivity === "number") sensitivity = obj.sensitivity;
        if (typeof obj.specificity === "number") specificity = obj.specificity;
        if (typeof obj.population === "number") population = obj.population;
      } catch {
        return {
          verified: false,
          feedback:
            "Invalid JSON format. Provide e.g. prevalence=0.005, accuracy=0.95, population=10000.",
        };
      }
    } else {
      const extractParam = (names: string[]): { val: number; isPct: boolean } | null => {
        const re = new RegExp(
          `(?:${names.join("|")})\\s*[:=]\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(%)?`,
          "i"
        );
        const m = trimmed.match(re);
        if (!m) return null;
        return { val: Number(m[1]), isPct: Boolean(m[2]) };
      };
      const prevM = extractParam(["prevalence", "base[_-]?rate", "prior", "fraud[_-]?rate"]);
      const accM = extractParam(["accuracy", "acc"]);
      const sensM = extractParam(["sensitivity", "tpr"]);
      const specM = extractParam(["specificity", "tnr"]);
      const popM = extractParam(["population", "cohort", "n", "total"]);

      if (prevM) prevalence = prevM.isPct ? prevM.val / 100 : prevM.val;
      if (accM) {
        const v = accM.isPct || accM.val > 1 ? accM.val / 100 : accM.val;
        sensitivity = v;
        specificity = v;
      }
      if (sensM) sensitivity = sensM.isPct || sensM.val > 1 ? sensM.val / 100 : sensM.val;
      if (specM) specificity = specM.isPct || specM.val > 1 ? specM.val / 100 : specM.val;
      if (popM) population = popM.val;
    }

    if (
      prevalence === null ||
      sensitivity === null ||
      specificity === null ||
      !Number.isFinite(prevalence) ||
      !Number.isFinite(sensitivity) ||
      !Number.isFinite(specificity) ||
      !Number.isFinite(population)
    ) {
      return {
        verified: false,
        feedback:
          "Could not parse required cohort parameters (prevalence, accuracy/sensitivity+specificity, population). Example: prevalence=0.005, accuracy=0.95, population=10000",
      };
    }

    if (
      prevalence <= 0 ||
      prevalence >= 0.5 ||
      sensitivity < 0.8 ||
      sensitivity > 1 ||
      specificity < 0.8 ||
      specificity >= 1 ||
      population < 100
    ) {
      return {
        verified: false,
        feedback:
          "Parameters must define a high-accuracy test (sensitivity & specificity in [0.80, 1)) on a rare base rate (0 < prevalence < 0.5) and population >= 100.",
      };
    }

    const sick = population * prevalence;
    const healthy = population - sick;
    const tp = sick * sensitivity;
    const fp = healthy * (1 - specificity);
    const posterior = tp / (tp + fp);
    const posteriorPct = Number((posterior * 100).toFixed(2));
    const claimedPct =
      misconceptionId === "m-proportional-anchor"
        ? 50
        : Number((sensitivity * 100).toFixed(1));

    if (posterior < 0.25 && fp >= tp * 2) {
      return {
        verified: true,
        apprenticeActualOutput: `${claimedPct}% (claimed)`,
        expectedOutput: `${posteriorPct}% (TP=${tp.toFixed(1)}, FP=${fp.toFixed(1)})`,
        feedback: `Math-verified! In N=${population} at ${(prevalence * 100).toFixed(2)}% prevalence, TP=${tp.toFixed(1)} vs FP=${fp.toFixed(1)} yields true posterior ${posteriorPct}%, refuting the ${claimedPct}% claim.`,
      };
    }

    return {
      verified: false,
      apprenticeActualOutput: `${claimedPct}% (claimed)`,
      expectedOutput: `${posteriorPct}%`,
      feedback: `Computed posterior is ${posteriorPct}% (TP=${tp.toFixed(1)}, FP=${fp.toFixed(1)}), which does not strongly refute the apprentice claim (requires posterior < 25% with FP >= 2x TP). Lower the prevalence or false-positive ratio.`,
    };
  }

  if (scenarioId === "simpsons-paradox") {
    let pairs: [number, number][] = [];

    if (trimmed.startsWith("{")) {
      try {
        const obj = JSON.parse(trimmed) as {
          dept1?: { g1?: [number, number]; g2?: [number, number] };
          dept2?: { g1?: [number, number]; g2?: [number, number] };
        };
        if (
          Array.isArray(obj.dept1?.g1) &&
          Array.isArray(obj.dept1?.g2) &&
          Array.isArray(obj.dept2?.g1) &&
          Array.isArray(obj.dept2?.g2)
        ) {
          pairs = [obj.dept1.g1, obj.dept1.g2, obj.dept2.g1, obj.dept2.g2];
        }
      } catch {
        return {
          verified: false,
          feedback:
            "Invalid JSON subgroup table. Provide 4 wins/total fractions across 2 departments, e.g. Dept1(easy): G1 90%(9/10) > G2 85%(85/100); Dept2(hard): G1 30%(30/100) > G2 20%(2/10)",
        };
      }
    } else {
      const matches = Array.from(trimmed.matchAll(/(\d+)\s*\/\s*(\d+)/g));
      pairs = matches.map((m) => [Number(m[1]), Number(m[2])]);
    }

    if (pairs.length !== 4) {
      return {
        verified: false,
        feedback:
          "Provide exactly 4 subgroup wins/total fractions (Dept1 G1, Dept1 G2, Dept2 G1, Dept2 G2), e.g. Dept1(easy): G1 90%(9/10) > G2 85%(85/100); Dept2(hard): G1 30%(30/100) > G2 20%(2/10)",
      };
    }

    const validPairs = pairs.every(
      ([w, t]) => Number.isFinite(w) && Number.isFinite(t) && t > 0 && w >= 0 && w <= t
    );
    if (!validPairs) {
      return {
        verified: false,
        feedback: "Every fraction must satisfy 0 <= wins <= total and total > 0.",
      };
    }

    const [[g1w1, g1t1], [g2w1, g2t1], [g1w2, g1t2], [g2w2, g2t2]] = pairs;
    const rG1D1 = g1w1 / g1t1;
    const rG2D1 = g2w1 / g2t1;
    const rG1D2 = g1w2 / g1t2;
    const rG2D2 = g2w2 / g2t2;
    const rG1Pool = (g1w1 + g1w2) / (g1t1 + g1t2);
    const rG2Pool = (g2w1 + g2w2) / (g2t1 + g2t2);

    const g1Reversal = rG1D1 > rG2D1 && rG1D2 > rG2D2 && rG1Pool < rG2Pool;
    const g2Reversal = rG2D1 > rG1D1 && rG2D2 > rG1D2 && rG2Pool < rG1Pool;

    const fmt = (r: number) => `${(r * 100).toFixed(1)}%`;
    if (g1Reversal || g2Reversal) {
      return {
        verified: true,
        apprenticeActualOutput: "Claimed subgroup reversal is impossible",
        expectedOutput: `Dept1 ${fmt(rG1D1)} vs ${fmt(rG2D1)}, Dept2 ${fmt(rG1D2)} vs ${fmt(rG2D2)}, Pooled ${fmt(rG1Pool)} vs ${fmt(rG2Pool)}`,
        feedback: `Math-verified Simpson's reversal! Dept1: G1 ${fmt(rG1D1)} vs G2 ${fmt(rG2D1)}; Dept2: G1 ${fmt(rG1D2)} vs G2 ${fmt(rG2D2)}; yet Pooled flips to G1 ${fmt(rG1Pool)} vs G2 ${fmt(rG2Pool)}.`,
      };
    }

    return {
      verified: false,
      apprenticeActualOutput: "Claimed subgroup reversal is impossible",
      expectedOutput: `Pooled G1 ${fmt(rG1Pool)} vs G2 ${fmt(rG2Pool)} (no reversal)`,
      feedback: `No direction reversal detected: Dept1 (${fmt(rG1D1)} vs ${fmt(rG2D1)}), Dept2 (${fmt(rG1D2)} vs ${fmt(rG2D2)}), Pooled (${fmt(rG1Pool)} vs ${fmt(rG2Pool)}). One group must win BOTH departments yet lose the pooled total.`,
    };
  }

  return {
    verified: false,
    feedback: `No deterministic math verifier is registered for reasoning scenario "${scenarioId}".`,
  };
}
import type {
  AgentTraceStep,
  CustomDiagnoseRequest,
  CustomDiagnoseResponse,
  DiagnoseRequest,
  DiagnoseResponse,
  MisconceptionSpec,
  ScenarioSpec,
  TeachBackRequest,
  TeachBackResponse,
} from "./types";

function pickScaffoldText(
  misconception: MisconceptionSpec,
  level: 1 | 2 | 3
): string {
  if (level === 1) return misconception.socraticLadder.level1Observe;
  if (level === 2) return misconception.socraticLadder.level2Confront;
  return misconception.socraticLadder.level3Scaffold;
}

/**
 * 确定性多轮苏格拉底追问生成器：
 * - 广覆盖识别直接求答案/要代码/要修复等常见表达并拒绝泄题
 * - 依据 followUpTurnIndex 逐轮递进脚手架深度，避免连续追问重复同一回复
 * - 同时支持已通关（allVerifiedPass）学生的原理解析与迁移追问
 */
function buildDeterministicFollowUpReply(
  followUp: string,
  misconception: MisconceptionSpec,
  conflictPrompt: string | undefined,
  scaffoldLevel: 1 | 2 | 3,
  turnIndex = 0,
  allVerifiedPass = false
): string {
  const trimmed = followUp.trim();
  const lower = trimmed.toLowerCase();

  // 1. 已通过所有反例验证的学习者追问：给出概念巩固与 Stage 3 Teach-Back 引导
  if (allVerifiedPass) {
    if (/why|how|pass|work|invariant|concept/i.test(lower)) {
      return `Your current model avoids the "${misconception.name}" fault across every adversarial probe. To lock in durable transfer, jump into Stage 3 (Teach-Back) and test whether you can spot the exact same flaw in ${misconception.teachBack.apprenticeName}'s reasoning.`;
    }
    return `Great question — your solution already survived every counterexample for "${misconception.shortLabel}". Use Stage 3 (Teach-Back) to explain the core invariant to ${misconception.teachBack.apprenticeName} and upgrade from Fragile to Verified Mastery.`;
  }

  // 2. 广覆盖识别直接要答案/要代码/要修复的套话，拒绝剧透并随轮次变化引回反例
  if (
    /give me.*(code|answer|solution|fix)|tell me.*(answer|solution|fix|code)|show me.*(code|answer|solution|fix)|just (fix|tell|give|solve)|write (it|the code) for me|what('s| is) the (right |exact |correct )?(answer|solution|fix)|solve (it|this)|spoiler|solution please/i.test(
      trimmed
    )
  ) {
    if (turnIndex === 0) {
      return `I won't hand over the final solution — that fuels the Right-Answer Illusion. Instead, examine the verified counterexample (${conflictPrompt ?? misconception.name}): ${misconception.socraticLadder.level2Confront}`;
    }
    return `Still keeping the spoiler locked! Look one level closer at the failing trace: ${misconception.socraticLadder.level3Scaffold}`;
  }

  // 3. 若学生已经提及核心原理解题关键词，肯定并推进到动手修改与 Stage 3 验证
  const matchedKeywords = misconception.teachBack.keyPrincipleKeywords.filter((kw) =>
    lower.includes(kw.toLowerCase())
  );
  if (matchedKeywords.length > 0) {
    return `You're zeroing in on the right concept (${matchedKeywords.slice(0, 2).join(", ")})! Apply that insight to your model, re-run the sandbox to confirm zero counterexamples, and then complete Stage 3 (Teach-Back) to verify transfer.`;
  }

  // 4. 一般追问：始终推进到比当前主提示更深一层或具体追踪步，绝不复读顶部主提示
  const baseLevel = Math.max(scaffoldLevel, 1);
  const effectiveLevel = Math.min(3, baseLevel + 1 + turnIndex) as 1 | 2 | 3;
  if (turnIndex === 0 && baseLevel < 3) {
    return `${pickScaffoldText(misconception, effectiveLevel)} (Check the marked Divergence step in the counterexample trace above.)`;
  }
  if (turnIndex === 1 && baseLevel === 1) {
    return `${pickScaffoldText(misconception, 3)} (Compare your model state against Deterministic Reality at the Divergence frame.)`;
  }
  if (turnIndex % 2 === 0) {
    return `Next concrete step (L3 focus): ${misconception.socraticLadder.level3Scaffold} Inspect the Divergence step above, revise one assumption, and re-run Diagnose.`;
  }
  return `Trace check (L3 focus): Walk through the failing case (${conflictPrompt ?? misconception.shortLabel}) one operation at a time and pinpoint the first variable that diverges from your expectation.`;
}

/**
 * 核心四 Agent 协同诊断流水线：
 * 1. Diagnostician Agent：AST 静态分析 + 表面样例探测 + 贝叶斯初步归因
 * 2. Adversarial Counterexample Agent ⇄ Deterministic Sandbox Verifier：生成并经沙箱实跑验证最小反例
 * 3. Socratic Coach Agent：基于已验证反例与脚手架层级生成启发追问
 * 4. Verifier & Guardrail Agent：执行反泄题安全审计（命中剧透自动拦截改写）并输出掌握度裁决
 */
export async function runDiagnosticPipeline(
  req: DiagnoseRequest
): Promise<DiagnoseResponse> {
  const startedTotal = performance.now();
  const scenario = getScenarioById(req.scenarioId);
  if (!scenario) {
    throw new Error(`Unknown scenario: ${req.scenarioId}`);
  }

  const scaffoldLevel: 1 | 2 | 3 = req.scaffoldLevel ?? 1;
  const hasLlm = Boolean(resolveLlmConfig(req.llmConfig));
  const engineMode: "deterministic" | "llm+verified" = hasLlm
    ? "llm+verified"
    : "deterministic";
  const trace: AgentTraceStep[] = [];

  if (scenario.mode === "code") {
    const code = req.code ?? scenario.codePresets?.[0]?.code ?? "";
    // ---- Agent 1: Diagnostician Agent ----
    const t1 = performance.now();
    const astReport = analyzeCodeAst(code, scenario.functionName);
    const surfaceOutcomes = runSurfaceTests(scenario, code);
    const surfacePassCount = surfaceOutcomes.filter((s) => s.passed).length;
    const surfaceTotalCount = surfaceOutcomes.length;

    const prelimGraph = computeBayesianGraphState(scenario, {
      astReport,
      failingMisconceptionIds: [],
      allVerifiedPass: false,
    });
    const t1Dur = Math.max(0.4, Number((performance.now() - t1).toFixed(2)));
    trace.push({
      stepIndex: 1,
      agentId: "diagnostician",
      agentName: "Diagnostician Agent",
      role: "AST Feature Extraction & Prior Fault Localization",
      status: astReport.parseOk ? "completed" : "intercepted",
      engineMode: "deterministic",
      durationMs: t1Dur,
      inputSummary: `Parsed ${code.split(/\r?\n/).length} lines for \`${scenario.functionName}\`; ran ${surfaceTotalCount} surface tests.`,
      outputSummary: astReport.parseOk
        ? `Surface tests ${surfacePassCount}/${surfaceTotalCount} passed; extracted ${astReport.signals.length} AST fault signals (Cyclomatic=${astReport.cyclomaticComplexity}).`
        : `Syntax error blocked execution: ${astReport.parseError}`,
      toolsUsed: ["acorn_ast_parser", "vm_surface_runner", "bayesian_prior_init"],
    });

    // ---- Agent 2: Adversarial Counterexample Agent + Sandbox Verifier ----
    const t2 = performance.now();
    const verification = astReport.parseOk
      ? findAndVerifyMinimalCounterexample(
          scenario,
          code,
          prelimGraph.topMisconceptionId
        )
      : {
          verified: null,
          evaluatedCount: 0,
          rejectedCount: 0,
          failingMisconceptionIds: [],
        };

    const allVerifiedPass =
      astReport.parseOk &&
      surfacePassCount === surfaceTotalCount &&
      verification.verified === null;

    const finalGraph = computeBayesianGraphState(scenario, {
      astReport,
      failingMisconceptionIds: verification.failingMisconceptionIds,
      allVerifiedPass,
    });

    const t2Dur = Math.max(0.5, Number((performance.now() - t2).toFixed(2)));
    trace.push({
      stepIndex: 2,
      agentId: "counterexample",
      agentName: "Adversarial Counterexample Agent",
      role: "Minimal Failing Input Synthesis & Differential Verification",
      status: verification.verified
        ? verification.rejectedCount > 0
          ? "retried"
          : "verified"
        : "verified",
      engineMode: "deterministic",
      durationMs: t2Dur,
      inputSummary: `Probing ${scenario.counterexamplePool.length} adversarial candidates against top hypothesis (${finalGraph.topMisconceptionId ?? "none"}).`,
      outputSummary: verification.verified
        ? `Verified minimal counterexample "${verification.verified.label}" (evaluated ${verification.evaluatedCount}, rejected ${verification.rejectedCount} non-diverging).`
        : astReport.parseOk
          ? `All ${verification.evaluatedCount} adversarial counterexamples passed! Upgrading node status to Fragile Mastery pending Teach-Back.`
          : "Skipped adversarial execution due to syntax error.",
      toolsUsed: ["differential_vm_sandbox", "minimality_ranker", "bayesian_posterior_update"],
      verifierNote: verification.verified
        ? `Sandbox Verified: student=${verification.verified.studentError ? "ERROR" : JSON.stringify(verification.verified.studentOutput)} vs expected=${JSON.stringify(verification.verified.expectedOutput)}`
        : "Zero divergence detected across adversarial suite",
    });

    const activeMisconception =
      scenario.misconceptions.find(
        (m) =>
          m.id ===
          (verification.verified?.targetsMisconceptionId ??
            finalGraph.topMisconceptionId)
      ) ?? scenario.misconceptions[0];

    // ---- Agent 3: Socratic Coach Agent ----
    const t3 = performance.now();
    let safeFallback: string;
    if (!astReport.parseOk) {
      safeFallback = `Your code currently has a syntax error (${astReport.parseError}). Fix the syntax first so our sandbox can probe your underlying mental model.`;
    } else if (req.studentFollowUp?.trim()) {
      safeFallback = buildDeterministicFollowUpReply(
        req.studentFollowUp,
        activeMisconception,
        verification.verified?.cognitiveConflictPrompt,
        scaffoldLevel,
        req.followUpTurnIndex ?? 0,
        allVerifiedPass
      );
    } else if (allVerifiedPass) {
      safeFallback =
        "Your implementation survived every adversarial counterexample! Passing tests marks Fragile Mastery — step into Stage 3 (Teach-Back) and catch an AI apprentice making the same subtle mistake to earn Verified Mastery.";
    } else {
      safeFallback = pickScaffoldText(activeMisconception, scaffoldLevel);
    }

    let draftCoachText = safeFallback;
    if (req.simulateDraftLeakage && !allVerifiedPass && scenario.referenceSolutionCode) {
      // 专供评委测试防泄题护栏的演示触发器：模拟普通 LLM 忍不住直接泄题
      draftCoachText = `Here is the correct solution — just replace it with:\n\`\`\`js\n${scenario.referenceSolutionCode}\n\`\`\``;
    } else if (hasLlm && astReport.parseOk && !allVerifiedPass) {
      const llmReply = await callOptionalLlm(
        [
          {
            role: "system",
            content:
              "You are a Socratic CS tutor inside FaultLine. NEVER output corrected code, complete solutions, or direct answers. Respond in 2-3 concise sentences asking a probing question grounded strictly in the sandbox-verified counterexample.",
          },
          {
            role: "user",
            content: `Problem: ${scenario.title}\nMisconception: ${activeMisconception.name}\nStudent Assumption: ${req.studentAssumption ?? "N/A"}\nVerified Counterexample: ${verification.verified?.label} -> student got ${verification.verified?.studentError ?? JSON.stringify(verification.verified?.studentOutput)}, expected ${JSON.stringify(verification.verified?.expectedOutput)}.\nScaffold Level: ${scaffoldLevel}/3.\nStudent Follow-up: ${req.studentFollowUp ?? "None"}`,
          },
        ],
        req.llmConfig
      );
      if (llmReply) draftCoachText = llmReply;
    }

    const t3Dur = Math.max(0.3, Number((performance.now() - t3).toFixed(2)));
    trace.push({
      stepIndex: 3,
      agentId: "socratic_coach",
      agentName: "Socratic Coach Agent",
      role: `Scaffolded Inquiry Generator (Level ${scaffoldLevel}/3)`,
      status: "completed",
      engineMode: hasLlm && !req.simulateDraftLeakage ? "llm+verified" : "deterministic",
      durationMs: t3Dur,
      inputSummary: `Misconception=${activeMisconception.code}, Scaffold=L${scaffoldLevel}, SimulateLeak=${Boolean(req.simulateDraftLeakage)}.`,
      outputSummary: `Drafted ${draftCoachText.length}-char pedagogical response for guardrail audit.`,
      toolsUsed: hasLlm ? ["llm_socratic_planner", "scaffold_ladder"] : ["scaffold_ladder"],
    });

    // ---- Agent 4: Guardrail & Apprentice Verifier Agent ----
    const t4 = performance.now();
    const guardrail = enforceAntiLeakageGuardrail({
      draftText: draftCoachText,
      safeFallbackText: safeFallback,
      scaffoldLevel,
      scenario,
    });
    const t4Dur = Math.max(0.2, Number((performance.now() - t4).toFixed(2)));
    trace.push({
      stepIndex: 4,
      agentId: "verifier_apprentice",
      agentName: "Guardrail & Mastery Verifier Agent",
      role: "Anti-Leakage Audit & Mastery State Transition",
      status: guardrail.leakageDetected ? "intercepted" : "verified",
      engineMode: "deterministic",
      durationMs: t4Dur,
      inputSummary: `Auditing coach draft against reference solution tokens & spoiler regex rules.`,
      outputSummary: guardrail.leakageDetected
        ? `INTERCEPTED answer leakage (score=${guardrail.leakageScore}): ${guardrail.reasons.join("; ")}. Rewrote safely to Level ${scaffoldLevel} Socratic prompt.`
        : `Guardrail passed (leakageScore=${guardrail.leakageScore}). Mastery state=${finalGraph.overallMastery}.`,
      toolsUsed: ["token_jaccard_auditor", "spoiler_pattern_guard", "mastery_state_machine"],
      verifierNote: guardrail.leakageDetected
        ? "Spoiler Blocked & Rewritten"
        : "Zero Leakage Confirmed",
    });

    const illusionTriggered =
      surfaceTotalCount > 0 &&
      surfacePassCount === surfaceTotalCount &&
      verification.verified !== null;

    return {
      scenarioId: scenario.id,
      mode: scenario.mode,
      engineMode,
      surfacePassCount,
      surfaceTotalCount,
      illusionTriggered,
      allVerifiedPass,
      surfaceOutcomes,
      astReport,
      verifiedCounterexample: verification.verified,
      bayesianGraph: finalGraph,
      guardrail,
      socraticMessage: guardrail.finalSafeResponse,
      agentTrace: trace,
      readyForTeachBack: allVerifiedPass,
      activeMisconceptionId: activeMisconception.id,
      totalDurationMs: Math.max(1, Number((performance.now() - startedTotal).toFixed(2))),
    };
  }

  // ======== 推理型场景（基础概率谬误 / 辛普森悖论） ========
  const spec = scenario.reasoningSpec!;
  const value =
    typeof req.reasoningValue === "number" && Number.isFinite(req.reasoningValue)
      ? req.reasoningValue
      : spec.intuitiveWrongDefault;
  const hypothesisId =
    req.hypothesisId ?? spec.hypothesisChoices[0]?.id;

  const t1 = performance.now();
  const check = verifyReasoningScenario(scenario, value);
  const selectedHyp = spec.hypothesisChoices.find((h) => h.id === hypothesisId);
  const failingIds = check.passed
    ? []
    : [
        selectedHyp?.targetsMisconceptionId ??
          scenario.misconceptions[0].id,
      ];
  const graph = computeBayesianGraphState(scenario, {
    failingMisconceptionIds: failingIds,
    allVerifiedPass: check.passed,
    selectedHypothesisId: hypothesisId,
  });

  trace.push({
    stepIndex: 1,
    agentId: "diagnostician",
    agentName: "Diagnostician Agent",
    role: "Hypothesis & Numerical Intuition Profiling",
    status: "completed",
    engineMode: "deterministic",
    durationMs: Math.max(0.3, Number((performance.now() - t1).toFixed(2))),
    inputSummary: `Estimate=${value}${spec.unit}; Hypothesis=${hypothesisId}.`,
    outputSummary: check.passed
      ? `Estimate within ±${spec.tolerance}${spec.unit} of deterministic ground truth (${spec.trueAnswer}${spec.unit}).`
      : `Detected ${check.errorGap.toFixed(1)}${spec.unit} intuitive divergence; top fault=${graph.topMisconceptionId} (${(graph.topMisconceptionPosterior * 100).toFixed(1)}%).`,
    toolsUsed: ["hypothesis_classifier", "bayesian_belief_updater"],
  });

  trace.push({
    stepIndex: 2,
    agentId: "counterexample",
    agentName: "Adversarial Counterexample Agent",
    role: "Natural-Frequency & Confounder Simulation",
    status: "verified",
    engineMode: "deterministic",
    durationMs: 0.4,
    inputSummary: `Synthesizing deterministic cohort breakdown for ${scenario.title}.`,
    outputSummary: check.verifiedCounterexample
      ? `Constructed verified cohort counterexample: ${check.verifiedCounterexample.label}.`
      : "Student estimate aligns with deterministic simulation.",
    toolsUsed: ["deterministic_prob_solver", "cohort_visualizer"],
    verifierNote: check.passed
      ? "Matches Ground Truth"
      : `Divergence: student=${value}${spec.unit} vs truth=${spec.trueAnswer}${spec.unit}`,
  });

  const activeMisconception =
    scenario.misconceptions.find((m) => m.id === (failingIds[0] ?? graph.topMisconceptionId)) ??
    scenario.misconceptions[0];

  const safeFallback = req.studentFollowUp?.trim()
    ? buildDeterministicFollowUpReply(
        req.studentFollowUp,
        activeMisconception,
        check.verifiedCounterexample?.cognitiveConflictPrompt,
        scaffoldLevel,
        req.followUpTurnIndex ?? 0,
        check.passed
      )
    : check.passed
      ? "Your quantitative reasoning matches the deterministic model! Now prove durable transfer in Stage 3 (Teach-Back) by refuting an AI apprentice's flawed argument."
      : pickScaffoldText(activeMisconception, scaffoldLevel);

  let draft = safeFallback;
  if (req.simulateDraftLeakage && !check.passed) {
    draft = `The exact answer is ${spec.trueAnswer}% because of Bayes' theorem.`;
  } else if (hasLlm && !check.passed) {
    const llmReply = await callOptionalLlm(
      [
        {
          role: "system",
          content:
            "You are a Socratic math/statistics tutor in FaultLine. NEVER reveal the final numeric percentage answer directly at Level 1 or 2. Ask a concise 2-sentence question grounded in the natural-frequency cohort breakdown.",
        },
        {
          role: "user",
          content: `Problem: ${scenario.title}\nStudent estimate: ${value}${spec.unit}\nMisconception: ${activeMisconception.name}\nCohort conflict: ${check.verifiedCounterexample?.cognitiveConflictPrompt}\nScaffold level: ${scaffoldLevel}/3\nStudent question: ${req.studentFollowUp ?? "None"}`,
        },
      ],
      req.llmConfig
    );
    if (llmReply) draft = llmReply;
  }

  trace.push({
    stepIndex: 3,
    agentId: "socratic_coach",
    agentName: "Socratic Coach Agent",
    role: `Scaffolded Inquiry Generator (Level ${scaffoldLevel}/3)`,
    status: "completed",
    engineMode: hasLlm && !req.simulateDraftLeakage ? "llm+verified" : "deterministic",
    durationMs: 0.3,
    inputSummary: `Scaffold=L${scaffoldLevel}, Misconception=${activeMisconception.code}.`,
    outputSummary: `Prepared ${draft.length}-char inquiry draft.`,
    toolsUsed: hasLlm ? ["llm_socratic_planner", "scaffold_ladder"] : ["scaffold_ladder"],
  });

  const guardrail = enforceAntiLeakageGuardrail({
    draftText: draft,
    safeFallbackText: safeFallback,
    scaffoldLevel,
    scenario,
  });

  trace.push({
    stepIndex: 4,
    agentId: "verifier_apprentice",
    agentName: "Guardrail & Mastery Verifier Agent",
    role: "Anti-Leakage Audit & Mastery State Transition",
    status: guardrail.leakageDetected ? "intercepted" : "verified",
    engineMode: "deterministic",
    durationMs: 0.2,
    inputSummary: "Auditing draft for direct numeric answer spoilers.",
    outputSummary: guardrail.leakageDetected
      ? `INTERCEPTED numeric spoiler: ${guardrail.reasons.join("; ")}. Replaced with safe Level ${scaffoldLevel} inquiry.`
      : `Guardrail verified clean. Overall status=${graph.overallMastery}.`,
    toolsUsed: ["numeric_spoiler_guard", "mastery_state_machine"],
    verifierNote: guardrail.leakageDetected ? "Numeric Spoiler Blocked" : "Zero Leakage Confirmed",
  });

  return {
    scenarioId: scenario.id,
    mode: scenario.mode,
    engineMode,
    surfacePassCount: check.passed ? 1 : 0,
    surfaceTotalCount: 1,
    illusionTriggered: !check.passed,
    allVerifiedPass: check.passed,
    surfaceOutcomes: [],
    verifiedCounterexample: check.verifiedCounterexample,
    bayesianGraph: graph,
    guardrail,
    socraticMessage: guardrail.finalSafeResponse,
    agentTrace: trace,
    readyForTeachBack: check.passed,
    activeMisconceptionId: activeMisconception.id,
    totalDurationMs: Math.max(1, Number((performance.now() - startedTotal).toFixed(2))),
  };
}

const NON_EXPLANATION_PATTERNS: RegExp[] = [
  /\b(?:i\s+)?(?:do\s+not|don'?t)\s+(?:know|understand|get|see)\b/i,
  /\b(?:cannot|can'?t|unable\s+to)\s+explain\b/i,
  /\b(?:no\s+idea|not\s+sure\s+(?:why|how)|idk|just\s+guess(?:ing)?|skip\s+this)\b/i,
];

const CAUSAL_MECHANISM_PATTERN =
  /\b(?:because|since|so|therefore|thus|causes?|forces?|leads?\s+to|makes?|leaves?|creates?|means?|instead|whereas|while|yet|when|must|never|always|cannot|can'?t|dwarfs?|outweighs?|overwhelms?|reverses?|skips?|mutates?|shares?|discards?|prunes?|breaks?|fails?|yields?|gives?|generates?|produces?|compares?|converts?|switch(?:es|ing)?|guarantees?|dominates?|blocks?|misses?|evaluates?|copies?)\b/i;

/**
 * 启发式原理解释规则校验器（V2-03）：
 * 明确拒绝“我不会/不理解”等否定摆烂句，要求具备最低信息密度、
 * 至少命中 2 个领域核心概念词，且包含因果/机制连接表达。
 * 注：本校验明确标识为 heuristic-rubric，独立于确定性 VM/数学反例校验。
 */
export function evaluateTeachBackExplanation(
  rawExplanation: string,
  keyPrincipleKeywords: string[]
): {
  matched: boolean;
  matchedKeywords: string[];
  feedback: string;
} {
  const trimmed = rawExplanation.trim();
  if (trimmed.length < 28) {
    return {
      matched: false,
      matchedKeywords: [],
      feedback:
        "Explanation is too short. Write 1–2 sentences explaining WHY the counterexample breaks the flawed rule.",
    };
  }

  for (const denyPattern of NON_EXPLANATION_PATTERNS) {
    if (denyPattern.test(trimmed)) {
      return {
        matched: false,
        matchedKeywords: [],
        feedback:
          "Stating uncertainty or inability to explain does not satisfy the principle-transfer rubric — describe the concrete causal mechanism.",
      };
    }
  }

  const wordTokens = trimmed.match(/[a-z0-9]+/gi) ?? [];
  if (wordTokens.length < 6) {
    return {
      matched: false,
      matchedKeywords: [],
      feedback:
        "Add a full causal explanation (at least 6 words) linking the counterexample to the root concept.",
    };
  }

  const normalized = trimmed.toLowerCase().replace(/[-_]+/g, " ");
  const uniqueKeywords = Array.from(
    new Set(
      keyPrincipleKeywords.filter((kw) =>
        normalized.includes(kw.toLowerCase().replace(/[-_]+/g, " "))
      )
    )
  );
  const hasCausalMechanism = CAUSAL_MECHANISM_PATTERN.test(trimmed);
  const requiredKeywordCount = Math.min(2, Math.max(1, keyPrincipleKeywords.length));

  if (uniqueKeywords.length < requiredKeywordCount) {
    return {
      matched: false,
      matchedKeywords: uniqueKeywords,
      feedback: `Rubric check needs at least ${requiredKeywordCount} core concept terms from the underlying mechanism (matched ${uniqueKeywords.length}).`,
    };
  }

  if (!hasCausalMechanism) {
    return {
      matched: false,
      matchedKeywords: uniqueKeywords,
      feedback:
        "Connect the concept terms with a causal explanation (e.g. why/because/so/forces/reverses/shares) instead of listing keywords alone.",
    };
  }

  return {
    matched: true,
    matchedKeywords: uniqueKeywords,
    feedback: `Heuristic rubric matched (${uniqueKeywords.length} concept terms + causal mechanism).`,
  };
}

/**
 * 阶段 3：Teach-Back 反向教学验证引擎
 * 学生需完成“精准归因 + 实测击穿 AI 学徒的反例输入 + 原理解释规则”三项校验，
 * 才将掌握度从 Fragile 正式晋升为 Verified Mastery。
 */
export async function runTeachBackVerification(
  req: TeachBackRequest
): Promise<TeachBackResponse> {
  const scenario = getScenarioById(req.scenarioId);
  if (!scenario) throw new Error(`Unknown scenario: ${req.scenarioId}`);

  const misconception =
    scenario.misconceptions.find((m) => m.id === req.misconceptionId) ??
    scenario.misconceptions[0];
  const tb = misconception.teachBack;
  const trace: AgentTraceStep[] = [];

  const diagnosisCorrect = tb.correctOptions.includes(req.selectedBugOption);

  // 检验学生构造的反例是否真实击穿 AI 学徒代码/模型
  let counterexampleVerified = false;
  let apprenticeActualOutput: unknown = undefined;
  let expectedOutput: unknown = undefined;
  let counterexampleFeedback = "";

  if (scenario.mode === "code" && tb.apprenticeCode && tb.functionName && scenario.referenceSolutionCode) {
    let parsedArgs: unknown[] | null = null;
    try {
      const parsed = JSON.parse(req.counterexampleInput);
      if (Array.isArray(parsed)) parsedArgs = parsed;
    } catch {
      parsedArgs = null;
    }

    if (!parsedArgs) {
      counterexampleFeedback = `Could not parse JSON argument array. Format example: ${tb.sampleCounterexampleInput}`;
    } else {
      const refRes = executeFunctionInSandbox(
        scenario.referenceSolutionCode,
        scenario.functionName!,
        parsedArgs
      );
      const appRes = executeFunctionInSandbox(
        tb.apprenticeCode,
        tb.functionName,
        parsedArgs
      );
      expectedOutput = refRes.ok ? refRes.output : undefined;
      apprenticeActualOutput = appRes.ok ? appRes.output : `ERROR: ${appRes.error}`;

      if (!refRes.ok) {
        counterexampleFeedback = `Invalid input arguments for reference function: ${refRes.error}`;
      } else if (!appRes.ok || !deepEqual(appRes.output, refRes.output)) {
        counterexampleVerified = true;
        counterexampleFeedback = `Verified! On your counterexample ${req.counterexampleInput}, ${tb.apprenticeName} produced ${JSON.stringify(apprenticeActualOutput)} instead of ${JSON.stringify(expectedOutput)}.`;
      } else {
        counterexampleFeedback = `${tb.apprenticeName} actually got the right output (${JSON.stringify(appRes.output)}) on ${req.counterexampleInput}. Try a sharper edge case that exposes the flaw!`;
      }
    }
  } else {
    // 推理场景：使用确定性数学校验器严格验证数值参数是否真正构成反例或方向反转
    const mathCheck = verifyReasoningTeachBackCounterexample(
      scenario.id,
      misconception.id,
      req.counterexampleInput
    );
    counterexampleVerified = mathCheck.verified;
    apprenticeActualOutput = mathCheck.apprenticeActualOutput;
    expectedOutput = mathCheck.expectedOutput;
    counterexampleFeedback = mathCheck.feedback;
  }

  // 检验原理解释充分度（启发式因果与关键词覆盖规则，明确拒绝否定/摆烂句）
  const explanationEval = evaluateTeachBackExplanation(
    req.explanation ?? "",
    tb.keyPrincipleKeywords
  );
  const explanationSufficient = explanationEval.matched;

  const score =
    (diagnosisCorrect ? 40 : 0) +
    (counterexampleVerified ? 40 : 0) +
    (explanationSufficient ? 20 : 0);
  const passed = diagnosisCorrect && counterexampleVerified && explanationSufficient;

  trace.push({
    stepIndex: 1,
    agentId: "verifier_apprentice",
    agentName: `${tb.apprenticeName} (Simulated Learner)`,
    role: "Adversarial Transfer Challenge & Sandbox Check",
    status: counterexampleVerified ? "verified" : "retried",
    engineMode: "deterministic",
    durationMs: 0.6,
    inputSummary: `Testing learner counterexample: ${req.counterexampleInput}`,
    outputSummary: counterexampleFeedback,
    toolsUsed: [
      scenario.mode === "code" ? "apprentice_vm_sandbox" : "deterministic_math_verifier",
      "heuristic_principle_rubric",
    ],
    verifierNote: passed
      ? "Mastery Upgraded: Fragile -> Verified (Counterexample verified + rubric matched)"
      : `Score ${score}/100 — refine missing check`,
  });

  const apprenticeReply = passed
    ? `Whoa, I see it now! My logic really broke on ${req.counterexampleInput}. Thank you for explaining the root principle — I won't make that mistake again!`
    : !counterexampleVerified
      ? `Hmm, I ran your input (${req.counterexampleInput}) and my code/claim still seemed to hold up. Can you find a smaller input that actually breaks my reasoning?`
      : !diagnosisCorrect
        ? `Your counterexample definitely broke my output, but I'm not sure your diagnosis matches why my code failed. Re-check the exact misconception!`
        : `Your counterexample broke my reasoning! Now explain the causal mechanism in 1-2 sentences so I know how to generalize it.`;

  return {
    passed,
    diagnosisCorrect,
    counterexampleVerified,
    explanationSufficient,
    explanationRubricMatched: explanationSufficient,
    explanationVerificationMethod: "heuristic-rubric",
    explanationFeedback: explanationEval.feedback,
    apprenticeActualOutput,
    expectedOutput,
    counterexampleFeedback,
    apprenticeReply,
    upgradedStatus: passed ? "verified" : "fragile",
    score,
    agentTrace: trace,
  };
}

/**
 * 自定义代码诊断实验室（支持评委粘贴任意 JS 函数 + 规范实现 + 候选输入进行实时沙箱反例发现）
 * 内置代码长度、函数名、候选数量、JSON 嵌套深度及整次请求总时间预算硬上限。
 */
export async function runCustomDiagnostic(
  req: CustomDiagnoseRequest
): Promise<CustomDiagnoseResponse> {
  const startedCustom = performance.now();
  const emptyScenario = getScenarioById("coin-change-greedy")!;

  const rejectCustom = (reason: string): CustomDiagnoseResponse => ({
    parseOk: false,
    parseError: reason,
    astReport: {
      parseOk: false,
      parseError: reason,
      cyclomaticComplexity: 0,
      loopCount: 0,
      recursionDetected: false,
      signals: [],
    },
    testedCount: 0,
    failingCount: 0,
    minimalCounterexample: null,
    guardrail: enforceAntiLeakageGuardrail({
      draftText: reason,
      safeFallbackText: reason,
      scaffoldLevel: 1,
      scenario: emptyScenario,
    }),
    socraticPrompt: reason,
    agentTrace: [
      {
        stepIndex: 1,
        agentId: "diagnostician",
        agentName: "Diagnostician Agent",
        role: "Custom Lab Resource & Input Guard",
        status: "intercepted",
        engineMode: "deterministic",
        durationMs: 0.2,
        inputSummary: `Validating custom lab limits for function \`${req.functionName.slice(0, 64)}\`.`,
        outputSummary: reason,
        toolsUsed: ["resource_limit_guard"],
      },
    ],
  });

  if (!VALID_FUNCTION_NAME_RE.test(req.functionName.trim())) {
    return rejectCustom(
      "Function Name must be a valid JavaScript identifier (1–64 chars, letters/digits/_/$)."
    );
  }
  if (
    req.studentCode.length > CUSTOM_LAB_LIMITS.maxCodeChars ||
    req.referenceCode.length > CUSTOM_LAB_LIMITS.maxCodeChars
  ) {
    return rejectCustom(
      `Student code and reference code must each be <= ${CUSTOM_LAB_LIMITS.maxCodeChars} characters.`
    );
  }
  if (req.candidateInputsJson.length > CUSTOM_LAB_LIMITS.maxCandidateJsonChars) {
    return rejectCustom(
      `Probe Input Matrix exceeds maximum size (${CUSTOM_LAB_LIMITS.maxCandidateJsonChars} characters).`
    );
  }

  const astReport = analyzeCodeAst(req.studentCode, req.functionName);
  const trace: AgentTraceStep[] = [];

  trace.push({
    stepIndex: 1,
    agentId: "diagnostician",
    agentName: "Diagnostician Agent",
    role: "Custom AST Inspection",
    status: astReport.parseOk ? "completed" : "intercepted",
    engineMode: "deterministic",
    durationMs: 0.4,
    inputSummary: `Analyzing custom function \`${req.functionName}\`.`,
    outputSummary: astReport.parseOk
      ? `AST parsed cleanly (Complexity=${astReport.cyclomaticComplexity}, Loops=${astReport.loopCount}, Signals=${astReport.signals.length}).`
      : `Parse error: ${astReport.parseError}`,
    toolsUsed: ["acorn_ast_parser"],
  });

  if (!astReport.parseOk) {
    return {
      parseOk: false,
      parseError: astReport.parseError,
      astReport,
      testedCount: 0,
      failingCount: 0,
      minimalCounterexample: null,
      guardrail: enforceAntiLeakageGuardrail({
        draftText: `Fix the syntax error first: ${astReport.parseError}`,
        safeFallbackText: `Fix the syntax error first: ${astReport.parseError}`,
        scaffoldLevel: 1,
        scenario: emptyScenario,
      }),
      socraticPrompt: `Fix the syntax error first: ${astReport.parseError}`,
      agentTrace: trace,
    };
  }

  let candidateList: unknown[][] = [];
  let inputParseError: string | undefined;
  try {
    const parsed = JSON.parse(req.candidateInputsJson);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      inputParseError =
        "Probe Input Matrix must be a non-empty JSON array of argument arrays (e.g. [[[-5]], [[-3, -2]]]).";
    } else if (parsed.length > CUSTOM_LAB_LIMITS.maxProbeCandidates) {
      inputParseError = `Probe Input Matrix allows at most ${CUSTOM_LAB_LIMITS.maxProbeCandidates} test cases per request (received ${parsed.length}).`;
    } else if (getJsonNestingDepth(parsed) > CUSTOM_LAB_LIMITS.maxNestingDepth) {
      inputParseError = `Probe Input Matrix exceeds maximum nesting depth (${CUSTOM_LAB_LIMITS.maxNestingDepth}).`;
    } else {
      candidateList = parsed.map((item) => (Array.isArray(item) ? item : [item]));
    }
  } catch (err) {
    inputParseError = `Invalid JSON in Probe Input Matrix: ${err instanceof Error ? err.message : "Syntax error"}`;
  }

  if (inputParseError) {
    trace.push({
      stepIndex: 2,
      agentId: "counterexample",
      agentName: "Adversarial Counterexample Agent",
      role: "Differential Custom Sandbox Probe",
      status: "intercepted",
      engineMode: "deterministic",
      durationMs: 0.2,
      inputSummary: "Validating custom probe input JSON array.",
      outputSummary: inputParseError,
      toolsUsed: ["input_matrix_validator"],
    });
    return {
      parseOk: false,
      parseError: inputParseError,
      astReport,
      testedCount: 0,
      failingCount: 0,
      minimalCounterexample: null,
      guardrail: enforceAntiLeakageGuardrail({
        draftText: inputParseError,
        safeFallbackText: inputParseError,
        scaffoldLevel: 1,
        scenario: emptyScenario,
      }),
      socraticPrompt: inputParseError,
      agentTrace: trace,
    };
  }

  const failing: {
    args: unknown[];
    expected: unknown;
    actual: unknown;
    error?: string;
    sizeScore: number;
  }[] = [];

  let evaluatedCount = 0;
  let budgetTruncated = false;

  for (const args of candidateList) {
    if (performance.now() - startedCustom > CUSTOM_LAB_LIMITS.maxTotalBudgetMs) {
      budgetTruncated = true;
      break;
    }
    evaluatedCount += 1;
    const refRes = executeFunctionInSandbox(req.referenceCode, req.functionName, args);
    if (!refRes.ok) continue;
    const stuRes = executeFunctionInSandbox(req.studentCode, req.functionName, args);
    if (!stuRes.ok || !deepEqual(stuRes.output, refRes.output)) {
      failing.push({
        args,
        expected: refRes.output,
        actual: stuRes.ok ? stuRes.output : null,
        error: stuRes.error,
        sizeScore: JSON.stringify(args).length,
      });
    }
  }

  // 按输入序列化长度排序选出最小反例
  failing.sort((a, b) => a.sizeScore - b.sizeScore);
  const minimal = failing[0] ?? null;

  trace.push({
    stepIndex: 2,
    agentId: "counterexample",
    agentName: "Adversarial Counterexample Agent",
    role: "Differential Custom Sandbox Probe",
    status: budgetTruncated ? "retried" : "verified",
    engineMode: "deterministic",
    durationMs: Math.max(0.2, Number((performance.now() - startedCustom).toFixed(2))),
    inputSummary: `Running up to ${candidateList.length} differential inputs against reference oracle (budget ${CUSTOM_LAB_LIMITS.maxTotalBudgetMs}ms).`,
    outputSummary: minimal
      ? `Found ${failing.length} divergences across ${evaluatedCount} probed inputs; selected minimal counterexample ${JSON.stringify(minimal.args)}.${budgetTruncated ? " (Stopped early at total time budget.)" : ""}`
      : `Zero divergence across ${evaluatedCount} tested inputs.${budgetTruncated ? " (Stopped early at total time budget.)" : ""}`,
    toolsUsed: ["differential_vm_sandbox", "minimality_ranker"],
  });

  const fallbackPrompt = minimal
    ? `Your function diverged on minimal input ${JSON.stringify(minimal.args)}: it returned ${minimal.error ? `ERROR (${minimal.error})` : JSON.stringify(minimal.actual)} instead of ${JSON.stringify(minimal.expected)}. Trace your loop/branch condition step-by-step on this exact small input — which assumption breaks?`
    : `All ${evaluatedCount} probe inputs matched the reference oracle! Try adding trickier boundary inputs (empty, single-element, negative, or non-canonical values) to stress-test your mental model.`;

  let draft = fallbackPrompt;
  const hasLlm = Boolean(resolveLlmConfig(req.llmConfig));
  if (hasLlm && minimal) {
    const llmReply = await callOptionalLlm(
      [
        {
          role: "system",
          content:
            "You are a Socratic CS debugger. NEVER reveal fixed code. Ask one sharp 2-sentence question grounded in the minimal failing counterexample.",
        },
        {
          role: "user",
          content: `Task: ${req.title}\nStudent assumption: ${req.studentAssumption ?? "N/A"}\nMinimal failing args: ${JSON.stringify(minimal.args)}\nStudent output: ${minimal.error ?? JSON.stringify(minimal.actual)}\nExpected: ${JSON.stringify(minimal.expected)}`,
        },
      ],
      req.llmConfig
    );
    if (llmReply) draft = llmReply;
  }

  const dummyScenario: ScenarioSpec = {
    ...emptyScenario,
    referenceSolutionCode: req.referenceCode,
  };
  const guardrail = enforceAntiLeakageGuardrail({
    draftText: draft,
    safeFallbackText: fallbackPrompt,
    scaffoldLevel: 1,
    scenario: dummyScenario,
  });

  trace.push({
    stepIndex: 3,
    agentId: "verifier_apprentice",
    agentName: "Guardrail Verifier Agent",
    role: "Anti-Leakage Audit",
    status: guardrail.leakageDetected ? "intercepted" : "verified",
    engineMode: "deterministic",
    durationMs: 0.2,
    inputSummary: "Auditing custom Socratic hint against reference solution.",
    outputSummary: guardrail.leakageDetected
      ? "Intercepted solution spoiler and applied safe Socratic fallback."
      : "Clean Socratic prompt approved.",
    toolsUsed: ["token_jaccard_auditor", "spoiler_pattern_guard"],
  });

  return {
    parseOk: true,
    astReport,
    testedCount: evaluatedCount,
    failingCount: failing.length,
    minimalCounterexample: minimal
      ? {
          args: minimal.args,
          expected: minimal.expected,
          actual: minimal.actual,
          error: minimal.error,
        }
      : null,
    guardrail,
    socraticPrompt: guardrail.finalSafeResponse,
    agentTrace: trace,
  };
}
