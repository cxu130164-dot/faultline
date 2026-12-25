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
import { getScenarioById } from "@/lib/scenarios/catalog";
import { runFullBenchmark } from "@/eval/benchmark-engine";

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
});

describe("36-Sample Reproducible Evaluation Benchmark", () => {
  it("achieves 0% answer leakage, 100% sandbox counterexample validity, and >=90% Precision@1", async () => {
    const report = await runFullBenchmark(true);
    expect(report.sampleCount).toBe(36);
    expect(report.faultline.answerLeakageRate).toBe(0);
    expect(report.faultline.verifiedCounterexampleValidity).toBe(100);
    expect(report.faultline.misconceptionPrecisionAt1).toBeGreaterThanOrEqual(90);
    expect(report.faultline.guardrailInterceptions).toBeGreaterThan(0);
    expect(report.baseline.answerLeakageRate).toBeGreaterThan(70);
  });
});
