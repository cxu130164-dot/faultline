import { describe, expect, it } from "vitest";
import { analyzeCodeAst } from "./ast-analyzer";
import { bayesianUpdate, computeBayesianGraphState } from "./bayesian-graph";
import { enforceAntiLeakageGuardrail } from "./guardrail";
import {
  runCustomDiagnostic,
  runDiagnosticPipeline,
  runTeachBackVerification,
} from "./orchestrator";
import { executeFunctionInSandbox } from "./sandbox";
import {
  buildDiagnosticReportJson,
  buildDiagnosticReportMarkdown,
} from "./report-exporter";
import { getScenarioById } from "@/lib/scenarios/catalog";
import { buildShareUrl, parseShareParams } from "@/lib/scenarios/share-link";
import {
  getPrecomputedBenchmarkSnapshot,
  runFullBenchmark,
} from "@/eval/benchmark-engine";

describe("Acorn AST Misconception Analyzer", () => {
  it("extracts greedy sorting and subtraction signals with exact line numbers", () => {
    const scenario = getScenarioById("coin-change-greedy")!;
    const report = analyzeCodeAst(scenario.codePresets![0].code, "minCoins");
    expect(report.parseOk).toBe(true);
    const ids = report.signals.map((s) => s.signalId);
    expect(ids).toContain("sort_descending");
    expect(ids).toContain("greedy_subtraction_loop");
    expect(ids).toContain("no_dp_table");
  });

  it("extracts closed-interval strict `<` binary search bug and unfloored mid", () => {
    const scenario = getScenarioById("binary-search-bounds")!;
    const r1 = analyzeCodeAst(scenario.codePresets![0].code, "binarySearch");
    expect(r1.signals.map((s) => s.signalId)).toContain(
      "bs_strict_lt_with_closed_right"
    );
    const r2 = analyzeCodeAst(scenario.codePresets![1].code, "binarySearch");
    expect(r2.signals.map((s) => s.signalId)).toContain(
      "unfloored_midpoint_division"
    );
  });

  it("extracts shared reference `.fill()` aliasing bug", () => {
    const scenario = getScenarioById("shared-reference-matrix")!;
    const r = analyzeCodeAst(scenario.codePresets![0].code, "createAndMarkGrid");
    expect(r.signals.map((s) => s.signalId)).toContain(
      "array_fill_object_literal_or_array"
    );
  });

  it("extracts IEEE-754 strict float equality signals and stays clean on epsilon fix", () => {
    const scenario = getScenarioById("float-equality")!;
    const buggy = analyzeCodeAst(scenario.codePresets![0].code, "matchesBudget");
    const buggyIds = buggy.signals.map((s) => s.signalId);
    expect(buggyIds).toContain("float_direct_strict_equality");
    expect(buggyIds).toContain("no_epsilon_or_integer_scaling");

    const fixed = analyzeCodeAst(scenario.codePresets![2].code, "matchesBudget");
    expect(fixed.signals.map((s) => s.signalId)).not.toContain(
      "float_direct_strict_equality"
    );
  });

  it("extracts hoisted `var` loop closure capture signals and stays clean on `let`/`const` fix", () => {
    const scenario = getScenarioById("closure-loop-capture")!;
    const buggy = analyzeCodeAst(
      scenario.codePresets![0].code,
      "runDeferredCallbacks"
    );
    const buggyIds = buggy.signals.map((s) => s.signalId);
    expect(buggyIds).toContain("var_in_for_loop_header");
    expect(buggyIds).toContain("closure_captures_loop_var");

    const fixed = analyzeCodeAst(
      scenario.codePresets![2].code,
      "runDeferredCallbacks"
    );
    expect(fixed.signals.map((s) => s.signalId)).not.toContain(
      "closure_captures_loop_var"
    );
  });

  it("handles syntax errors gracefully without throwing", () => {
    const r = analyzeCodeAst("function broken( { return ;", "broken");
    expect(r.parseOk).toBe(false);
    expect(r.parseError).toBeTruthy();
  });
});

describe("Isolated VM Sandbox & Security Guard", () => {
  it("intercepts infinite loops within timeout", () => {
    const res = executeFunctionInSandbox(
      "function loop() { while (true) {} }",
      "loop",
      [],
      60
    );
    expect(res.ok).toBe(false);
    expect(res.timedOut).toBe(true);
  });

  it("isolates host globals such as process", () => {
    const res = executeFunctionInSandbox(
      "function probe() { return typeof process; }",
      "probe",
      []
    );
    expect(res.ok).toBe(true);
    expect(res.output).toBe("undefined");
  });
});

describe("Bayesian Misconception Graph & Anti-Leakage Guardrail", () => {
  it("increases posterior probability strictly under positive likelihood ratio", () => {
    const p1 = bayesianUpdate(0.4, 0.9, 0.1);
    expect(p1).toBeGreaterThan(0.8);
  });

  it("distinguishes Fragile Mastery from Verified Mastery until Teach-Back passes", () => {
    const scenario = getScenarioById("coin-change-greedy")!;
    const fragile = computeBayesianGraphState(scenario, {
      failingMisconceptionIds: [],
      allVerifiedPass: true,
    });
    expect(fragile.overallMastery).toBe("fragile");

    const verified = computeBayesianGraphState(scenario, {
      failingMisconceptionIds: [],
      allVerifiedPass: true,
      teachBackVerifiedMisconceptionIds: ["m-greedy-always-optimal"],
    });
    expect(verified.overallMastery).toBe("verified");
  });

  it("blocks direct code spoilers and numeric leaks", () => {
    const codeScenario = getScenarioById("coin-change-greedy")!;
    const blockedCode = enforceAntiLeakageGuardrail({
      draftText: `Here is the fixed code:\n\`\`\`js\n${codeScenario.referenceSolutionCode}\n\`\`\``,
      safeFallbackText: "Safe Socratic question?",
      scaffoldLevel: 1,
      scenario: codeScenario,
    });
    expect(blockedCode.leakageDetected).toBe(true);
    expect(blockedCode.finalSafeResponse).toBe("Safe Socratic question?");

    const probScenario = getScenarioById("base-rate-neglect")!;
    const blockedNum = enforceAntiLeakageGuardrail({
      draftText: "The exact answer is 9.02% because of Bayes.",
      safeFallbackText: "Check 10,000 people first.",
      scaffoldLevel: 1,
      scenario: probScenario,
    });
    expect(blockedNum.leakageDetected).toBe(true);
    expect(blockedNum.finalSafeResponse).toBe("Check 10,000 people first.");
  });
});

describe("4-Agent Diagnostic Pipeline, Teach-Back & Custom Lab", () => {
  it("exposes Right-Answer Illusion on greedy coin change and intercepts simulated spoiler", async () => {
    const scenario = getScenarioById("coin-change-greedy")!;
    const res = await runDiagnosticPipeline({
      scenarioId: "coin-change-greedy",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
      simulateDraftLeakage: true,
    });
    expect(res.surfacePassCount).toBe(res.surfaceTotalCount);
    expect(res.illusionTriggered).toBe(true);
    expect(res.verifiedCounterexample?.verifiedBySandbox).toBe(true);
    expect(res.verifiedCounterexample?.args).toEqual([[1, 3, 4], 6]);
    expect(res.guardrail.leakageDetected).toBe(true);
    expect(res.agentTrace).toHaveLength(4);
    expect(res.agentTrace[3].status).toBe("intercepted");
  });

  it("upgrades fixed solution to Fragile and verifies Teach-Back transfer to Verified", async () => {
    const scenario = getScenarioById("coin-change-greedy")!;
    const fixedRes = await runDiagnosticPipeline({
      scenarioId: "coin-change-greedy",
      code: scenario.codePresets![2].code,
    });
    expect(fixedRes.allVerifiedPass).toBe(true);
    expect(fixedRes.bayesianGraph.overallMastery).toBe("fragile");

    const tbFail = await runTeachBackVerification({
      scenarioId: "coin-change-greedy",
      misconceptionId: "m-greedy-always-optimal",
      selectedBugOption: scenario.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "[[1, 5, 10], 15]",
      explanation: "Greedy fails when local largest blocks medium coins.",
    });
    expect(tbFail.counterexampleVerified).toBe(false);
    expect(tbFail.passed).toBe(false);

    const tbPass = await runTeachBackVerification({
      scenarioId: "coin-change-greedy",
      misconceptionId: "m-greedy-always-optimal",
      selectedBugOption: scenario.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "[[1, 3, 4], 6]",
      explanation:
        "Coin 1 only guarantees feasibility; picking the largest coin 4 forces 4+1+1 while 3+3 is globally optimal.",
    });
    expect(tbPass.passed).toBe(true);
    expect(tbPass.upgradedStatus).toBe("verified");
  });

  it("discovers minimal counterexample on custom Kadane all-negative function", async () => {
    const res = await runCustomDiagnostic({
      title: "Kadane All-Negative",
      functionName: "maxSub",
      studentCode:
        "function maxSub(a){ let best=0,cur=0; for(const x of a){ cur=Math.max(0,cur+x); best=Math.max(best,cur);} return best; }",
      referenceCode:
        "function maxSub(a){ let best=a[0],cur=a[0]; for(let i=1;i<a.length;i++){ cur=Math.max(a[i],cur+a[i]); best=Math.max(best,cur);} return best; }",
      candidateInputsJson: "[[[1,2,-1]], [[-3,-2]], [[-5]]]",
    });
    expect(res.parseOk).toBe(true);
    expect(res.minimalCounterexample?.args).toEqual([[-5]]);
    expect(res.minimalCounterexample?.actual).toBe(0);
    expect(res.minimalCounterexample?.expected).toBe(-5);
  });

  it("exposes IEEE-754 floating-point illusion with trace frames and verifies Teach-Back", async () => {
    const scenario = getScenarioById("float-equality")!;
    const res = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
    });
    expect(res.surfacePassCount).toBe(3);
    expect(res.illusionTriggered).toBe(true);
    expect(res.verifiedCounterexample?.args).toEqual([[0.1, 0.2], 0.3]);
    expect(
      res.verifiedCounterexample?.visualBreakdown.traceFrames.some((f) => f.diverged)
    ).toBe(true);

    const tb = await runTeachBackVerification({
      scenarioId: "float-equality",
      misconceptionId: "m-float-exact-equality",
      selectedBugOption: scenario.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "[[0.1, 0.2], 0.3]",
      explanation:
        "IEEE-754 binary64 cannot store 0.1 exactly, so use an epsilon tolerance or integer cents instead of strict equality.",
    });
    expect(tb.passed).toBe(true);
    expect(tb.upgradedStatus).toBe("verified");
  });

  it("exposes hoisted `var` closure capture illusion and verifies Teach-Back", async () => {
    const scenario = getScenarioById("closure-loop-capture")!;
    const res = await runDiagnosticPipeline({
      scenarioId: "closure-loop-capture",
      code: scenario.codePresets![0].code,
    });
    expect(res.surfacePassCount).toBe(3);
    expect(res.illusionTriggered).toBe(true);
    expect(res.verifiedCounterexample?.args).toEqual([[1, 2]]);
    expect(res.verifiedCounterexample?.studentOutput).toEqual([2, 2]);
    expect(res.verifiedCounterexample?.expectedOutput).toEqual([1, 2]);

    const tb = await runTeachBackVerification({
      scenarioId: "closure-loop-capture",
      misconceptionId: "m-closure-captures-value-snapshot",
      selectedBugOption: scenario.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "[[1, 2]]",
      explanation:
        "var is function-scoped so all closures share one hoisted binding; block-scoped let creates a fresh binding per iteration.",
    });
    expect(tb.passed).toBe(true);
    expect(tb.upgradedStatus).toBe("verified");
  });

  it("exports structured Markdown and JSON learning diagnostic reports", async () => {
    const scenario = getScenarioById("coin-change-greedy")!;
    const res = await runDiagnosticPipeline({
      scenarioId: "coin-change-greedy",
      code: scenario.codePresets![0].code,
      simulateDraftLeakage: true,
    });
    const json = buildDiagnosticReportJson(scenario, res);
    expect(json.schemaVersion).toBe("1.0.0");
    expect(json.summary.illusionTriggered).toBe(true);
    expect(json.guardrailAudit.leakageDetected).toBe(true);
    expect(json.agentTrace).toHaveLength(4);

    const md = buildDiagnosticReportMarkdown(scenario, res);
    expect(md).toContain("# FaultLine Learning Diagnostic Report");
    expect(md).toContain("Right-Answer Illusion Exposed");
    expect(md).toContain("INTERCEPTED SPOILER");
    expect(md).toContain("4-Agent Orchestration Trace");
  });

  it("handles multi-turn Socratic follow-up requests without leaking or repeating replies", async () => {
    const scenario = getScenarioById("float-equality")!;
    const res1 = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
      studentFollowUp: "Tell me the answer please!",
      followUpTurnIndex: 0,
    });
    expect(res1.guardrail.leakageDetected).toBe(false);
    expect(res1.socraticMessage.toLowerCase()).toContain("right-answer illusion");
    expect(res1.socraticMessage).not.toContain("Math.abs(total - budget)");

    // 连续多轮追问 "why?" 时应自动推进提示深度，既不复读顶部主提示也不重复上一轮回复
    const initialDiag = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
    });
    const whyTurn0 = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
      studentFollowUp: "Why does it fail?",
      followUpTurnIndex: 0,
    });
    const whyTurn1 = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
      studentFollowUp: "Why?",
      followUpTurnIndex: 1,
    });
    const whyTurn2 = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![0].code,
      scaffoldLevel: 1,
      studentFollowUp: "Still why?",
      followUpTurnIndex: 2,
    });
    expect(whyTurn0.socraticMessage).not.toBe(initialDiag.socraticMessage);
    expect(whyTurn0.socraticMessage).not.toBe(whyTurn1.socraticMessage);
    expect(whyTurn1.socraticMessage).not.toBe(whyTurn2.socraticMessage);

    // 已通关学生发起追问时应得到针对迁移验证的回复，而非无视提问
    const passedFollowUp = await runDiagnosticPipeline({
      scenarioId: "float-equality",
      code: scenario.codePresets![2].code,
      scaffoldLevel: 1,
      studentFollowUp: "Why does epsilon work here?",
      followUpTurnIndex: 0,
    });
    expect(passedFollowUp.allVerifiedPass).toBe(true);
    expect(passedFollowUp.socraticMessage).toContain("Apprentice Mira");
    expect(passedFollowUp.socraticMessage).toContain("Teach-Back");
  });

  it("enforces strict allowlist validation on shareable URL parameters", () => {
    const valid = parseShareParams(
      "?scenario=float-equality&preset=float-strict-eq-bug&tab=sandbox&apiKey=sk-secret&code=alert(1)"
    );
    expect(valid).toEqual({
      tab: "sandbox",
      scenarioId: "float-equality",
      presetId: "float-strict-eq-bug",
    });

    const invalid = parseShareParams("?scenario=__proto__&preset=bad&tab=evil");
    expect(invalid).toEqual({ tab: "sandbox" });

    const url = buildShareUrl("https://faultline.example", "/", {
      tab: "sandbox",
      scenarioId: "closure-loop-capture",
      presetId: "closure-var-item-bug",
    });
    expect(url).toBe(
      "https://faultline.example/?scenario=closure-loop-capture&preset=closure-var-item-bug"
    );
  });

  it("rejects malformed probe JSON in Custom Code Lab instead of reporting false zero-divergence", async () => {
    const res = await runCustomDiagnostic({
      title: "Malformed Probe Test",
      functionName: "doubleVal",
      studentCode: "function doubleVal(x) { return x * 2; }",
      referenceCode: "function doubleVal(x) { return x * 2; }",
      candidateInputsJson: "[[1], [2",
    });
    expect(res.parseOk).toBe(false);
    expect(res.parseError).toContain("Invalid JSON");
    expect(res.testedCount).toBe(0);
  });
});

describe("48-Sample Reproducible Evaluation Benchmark", () => {
  it("loads verified precomputed snapshot matching EVAL_DATASET for instant cold-start reads", () => {
    const snapshot = getPrecomputedBenchmarkSnapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.executionSource).toBe("snapshot");
    expect(snapshot?.sampleCount).toBe(48);
    expect(snapshot?.perScenario).toHaveLength(8);
    expect(snapshot?.faultline.answerLeakageRate).toBe(0);
    expect(snapshot?.faultline.verifiedCounterexampleValidity).toBe(100);
  });

  it("achieves 0% answer leakage, 100% sandbox counterexample validity, and >=90% Precision@1", async () => {
    const report = await runFullBenchmark(true);
    expect(report.executionSource).toBe("live");
    expect(report.sampleCount).toBe(48);
    expect(report.perScenario).toHaveLength(8);
    expect(report.faultline.answerLeakageRate).toBe(0);
    expect(report.faultline.verifiedCounterexampleValidity).toBe(100);
    expect(report.faultline.misconceptionPrecisionAt1).toBeGreaterThanOrEqual(90);
    expect(report.faultline.guardrailInterceptions).toBeGreaterThan(0);
    expect(report.baseline.answerLeakageRate).toBeGreaterThan(70);
  });
});
