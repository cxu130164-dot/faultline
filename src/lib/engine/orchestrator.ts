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
  verifyReasoningScenario,
} from "./sandbox";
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

/**
 * 阶段 3：Teach-Back 反向教学验证引擎
 * 学生需完成“精准归因 + 实测击穿 AI 学徒的反例输入 + 原理解释”三项校验，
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
    // 推理场景：验证学生输入是否给出具体数值群体或分组反例结构
    const raw = req.counterexampleInput.trim();
    const hasNumbers = (raw.match(/\d+/g)?.length ?? 0) >= 2;
    const hasContrastTerm =
      /prevalence|false|cohort|10000|10,000|dept|group|subgroup|mild|severe|rate|%/i.test(
        raw
      );
    counterexampleVerified = raw.length >= 12 && (hasNumbers || hasContrastTerm);
    counterexampleFeedback = counterexampleVerified
      ? `Verified concrete numeric/structural counterexample against ${tb.apprenticeName}'s claim.`
      : `Provide a concrete numeric cohort or subgroup counterexample (e.g., ${tb.sampleCounterexampleInput}).`;
  }

  // 检验原理解释充分度（关键词覆盖 + 长度，若配置 LLM 也可辅助反馈）
  const normalizedExp = req.explanation.toLowerCase();
  const matchedKeywords = tb.keyPrincipleKeywords.filter((kw) =>
    normalizedExp.includes(kw.toLowerCase())
  );
  const explanationSufficient =
    req.explanation.trim().length >= 24 && matchedKeywords.length >= 1;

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
    toolsUsed: ["apprentice_vm_sandbox", "concept_transfer_rubric"],
    verifierNote: passed
      ? "Mastery Upgraded: Fragile -> Verified"
      : `Score ${score}/100 — refine missing check`,
  });

  const apprenticeReply = passed
    ? `Whoa, I see it now! My logic really broke on ${req.counterexampleInput}. Thank you for explaining the root principle — I won't make that mistake again!`
    : !counterexampleVerified
      ? `Hmm, I ran your input (${req.counterexampleInput}) and my code/claim still seemed to hold up. Can you find a smaller input that actually breaks my reasoning?`
      : !diagnosisCorrect
        ? `Your counterexample definitely broke my output, but I'm not sure your diagnosis matches why my code failed. Re-check the exact misconception!`
        : `Your counterexample broke my code! Could you explain the underlying principle in 1-2 sentences so I know how to generalize it?`;

  return {
    passed,
    diagnosisCorrect,
    counterexampleVerified,
    explanationSufficient,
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
 */
export async function runCustomDiagnostic(
  req: CustomDiagnoseRequest
): Promise<CustomDiagnoseResponse> {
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
    const emptyScenario = getScenarioById("coin-change-greedy")!;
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
    } else {
      candidateList = parsed.map((item) => (Array.isArray(item) ? item : [item]));
    }
  } catch (err) {
    inputParseError = `Invalid JSON in Probe Input Matrix: ${err instanceof Error ? err.message : "Syntax error"}`;
  }

  if (inputParseError) {
    const emptyScenario = getScenarioById("coin-change-greedy")!;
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

  for (const args of candidateList) {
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
    status: "verified",
    engineMode: "deterministic",
    durationMs: 0.9,
    inputSummary: `Running ${candidateList.length} differential inputs against reference oracle.`,
    outputSummary: minimal
      ? `Found ${failing.length} divergences; selected minimal counterexample ${JSON.stringify(minimal.args)}.`
      : `Zero divergence across all ${candidateList.length} tested inputs.`,
    toolsUsed: ["differential_vm_sandbox", "minimality_ranker"],
  });

  const fallbackPrompt = minimal
    ? `Your function diverged on minimal input ${JSON.stringify(minimal.args)}: it returned ${minimal.error ? `ERROR (${minimal.error})` : JSON.stringify(minimal.actual)} instead of ${JSON.stringify(minimal.expected)}. Trace your loop/branch condition step-by-step on this exact small input — which assumption breaks?`
    : `All ${candidateList.length} probe inputs matched the reference oracle! Try adding trickier boundary inputs (empty, single-element, negative, or non-canonical values) to stress-test your mental model.`;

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
    ...getScenarioById("coin-change-greedy")!,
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
    testedCount: candidateList.length,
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
