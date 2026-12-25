import { describe, expect, it } from "vitest";
import { analyzeCodeAst } from "./ast-analyzer";
import { bayesianUpdate, computeBayesianGraphState } from "./bayesian-graph";
import {
  detectReasoningNumericLeak,
  enforceAntiLeakageGuardrail,
} from "./guardrail";
import {
  createPinnedPublicLookup,
  isPrivateOrReservedIp,
  resolveLlmConfig,
  resolvePinnedPublicAddresses,
  validateSafeLlmBaseUrl,
} from "./llm-client";
import {
  exceedsJsonNestingDepth,
  readJsonBodyWithByteLimit,
} from "./http-limits";
import {
  evaluateTeachBackExplanation,
  runCustomDiagnostic,
  runDiagnosticPipeline,
  runTeachBackVerification,
  verifyReasoningTeachBackCounterexample,
} from "./orchestrator";
import { executeFunctionInSandbox } from "./sandbox";
import {
  buildDiagnosticReportJson,
  buildDiagnosticReportMarkdown,
} from "./report-exporter";
import { SCENARIO_ALLOWLIST } from "@/lib/scenarios/allowlist";
import { SCENARIO_CATALOG, getScenarioById } from "@/lib/scenarios/catalog";
import { getPublicScenarioCatalog } from "@/lib/scenarios/public-catalog";
import { buildShareUrl, parseShareParams } from "@/lib/scenarios/share-link";
import {
  BENCHMARK_ENGINE_VERSION,
  computeBenchmarkDatasetDigest,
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

  it("blocks host realm Function constructor escapes and host prototype pollution (F-01)", () => {
    const payloads = [
      `function exploit() { return Math.constructor.constructor("return process")(); }`,
      `function exploit() { return [].constructor.constructor("return process")(); }`,
      `function exploit() { return ({}).constructor.constructor("return process")(); }`,
      `function exploit() { return (function(){}).constructor("return process")(); }`,
    ];
    for (const code of payloads) {
      const res = executeFunctionInSandbox(code, "exploit", [], 80);
      expect(res.ok).toBe(false);
    }

    const polluteRes = executeFunctionInSandbox(
      `function pollute() { Array.prototype.__faultlinePolluted = "yes"; return [].__faultlinePolluted; }`,
      "pollute",
      []
    );
    expect(polluteRes.ok).toBe(true);
    expect((Array.prototype as unknown as Record<string, unknown>).__faultlinePolluted).toBeUndefined();

    const injectedFn = executeFunctionInSandbox(
      `function ok() { return 1; }`,
      `ok; process.exit(1);//`,
      []
    );
    expect(injectedFn.ok).toBe(false);
    expect(injectedFn.error).toContain("Invalid function name");
  });

  it("enforces timeout over malicious return getters and thrown error getters (F-03)", () => {
    const getterReturn = executeFunctionInSandbox(
      `function trap() { return { get hang() { while (true) {} } }; }`,
      "trap",
      [],
      60
    );
    expect(getterReturn.ok).toBe(false);
    expect(getterReturn.timedOut).toBe(true);

    const getterThrow = executeFunctionInSandbox(
      `function trap() { throw { get message() { while (true) {} } }; }`,
      "trap",
      [],
      60
    );
    expect(getterThrow.ok).toBe(false);
    expect(getterThrow.timedOut).toBe(true);
  });

  it("prevents env API key exfiltration via request baseUrl and blocks SSRF targets (F-02)", () => {
    const prevKey = process.env.FAULTLINE_LLM_API_KEY;
    const prevBase = process.env.FAULTLINE_LLM_BASE_URL;
    try {
      process.env.FAULTLINE_LLM_API_KEY = "sk-server-secret";
      process.env.FAULTLINE_LLM_BASE_URL = "https://api.openai.com/v1";

      // 请求仅提供恶意 baseUrl 而不提供 apiKey 时，必须忽略请求 baseUrl，绑定服务端地址
      const resolved = resolveLlmConfig({
        baseUrl: "https://attacker.example.com/steal",
      });
      expect(resolved).not.toBeNull();
      expect(resolved?.baseUrl).toBe("https://api.openai.com/v1");
      expect(resolved?.apiKey).toBe("sk-server-secret");

      // BYOK 模式传入非法/内网地址必须直接拒绝
      expect(
        resolveLlmConfig({
          apiKey: "sk-user",
          baseUrl: "http://169.254.169.254/latest/meta-data",
        })
      ).toBeNull();
      expect(
        resolveLlmConfig({
          apiKey: "sk-user",
          baseUrl: "https://127.0.0.1/v1",
        })
      ).toBeNull();
      expect(validateSafeLlmBaseUrl("https://localhost/v1")).toBeNull();
      expect(validateSafeLlmBaseUrl("https://metadata.google.internal/v1")).toBeNull();
      expect(validateSafeLlmBaseUrl("https://[::1]/v1")).toBeNull();
      expect(validateSafeLlmBaseUrl("https://api.openai.com:8443/v1")).toBeNull();
      expect(validateSafeLlmBaseUrl("https://api.openai.com/v1/")).toBe(
        "https://api.openai.com/v1"
      );

      expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
      expect(isPrivateOrReservedIp("10.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("192.168.1.5")).toBe(true);
      expect(isPrivateOrReservedIp("::1")).toBe(true);
      expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
    } finally {
      if (prevKey === undefined) delete process.env.FAULTLINE_LLM_API_KEY;
      else process.env.FAULTLINE_LLM_API_KEY = prevKey;
      if (prevBase === undefined) delete process.env.FAULTLINE_LLM_BASE_URL;
      else process.env.FAULTLINE_LLM_BASE_URL = prevBase;
    }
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

  it("blocks natural-language percent, decimal, and ratio bypasses in reasoning guardrails without false positives (F-05)", () => {
    const probScenario = getScenarioById("base-rate-neglect")!;
    const bypassDrafts = [
      "P(Disease | Positive) is 9.02 percent.",
      "The posterior probability is roughly 9 pct.",
      "Bayes gives a probability of 0.0902.",
      "That works out to 9.9 / 109.8.",
      "Only 10 out of 110 positives are actually sick.",
    ];
    for (const draft of bypassDrafts) {
      const checked = enforceAntiLeakageGuardrail({
        draftText: draft,
        safeFallbackText: "Use the 10,000 cohort first.",
        scaffoldLevel: 1,
        scenario: probScenario,
      });
      expect(checked.leakageDetected).toBe(true);
      expect(checked.finalSafeResponse).toBe("Use the 10,000 cohort first.");
    }

    // 合法的 L2 教学脚手架不得误杀（含 1%、9,990、87%、92% 等已知题干参数）
    expect(
      detectReasoningNumericLeak(
        probScenario.misconceptions[0].socraticLadder.level2Confront,
        probScenario.reasoningSpec!.trueAnswer
      )
    ).toBeNull();
    const simpson = getScenarioById("simpsons-paradox")!;
    expect(
      detectReasoningNumericLeak(
        simpson.misconceptions[0].socraticLadder.level2Confront,
        simpson.reasoningSpec!.trueAnswer
      )
    ).toBeNull();
    expect(
      detectReasoningNumericLeak(
        "The reweighted rate for B is 88.7 percent.",
        simpson.reasoningSpec!.trueAnswer
      )
    ).not.toBeNull();
  });

  it("strips reference solutions and hidden pools from public client catalog and keeps allowlist synced (F-04)", () => {
    const publicCatalog = getPublicScenarioCatalog();
    expect(publicCatalog).toHaveLength(SCENARIO_CATALOG.length);
    for (const pub of publicCatalog) {
      const raw = pub as unknown as Record<string, unknown>;
      expect(raw.referenceSolutionCode).toBeUndefined();
      expect(raw.surfaceTests).toBeUndefined();
      expect(raw.counterexamplePool).toBeUndefined();
      expect(raw.concepts).toBeUndefined();
      if (pub.reasoningSpec) {
        expect(
          (pub.reasoningSpec as unknown as Record<string, unknown>).trueAnswer
        ).toBeUndefined();
      }
    }
    expect(SCENARIO_ALLOWLIST.map((e) => e.id)).toEqual(
      SCENARIO_CATALOG.map((s) => s.id)
    );
    for (const sc of SCENARIO_CATALOG) {
      const entry = SCENARIO_ALLOWLIST.find((e) => e.id === sc.id);
      const expectedPresets =
        sc.mode === "code"
          ? (sc.codePresets ?? []).map((p) => p.id)
          : (sc.reasoningSpec?.reasoningPresets ?? []).map((p) => p.id);
      expect(entry?.presetIds).toEqual(expectedPresets);
    }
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

  it("rejects malformed probe JSON and excessive probe counts in Custom Code Lab (F-07)", async () => {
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

    const tooMany = Array.from({ length: 25 }, (_, i) => [i]);
    const capped = await runCustomDiagnostic({
      title: "Too Many Probes",
      functionName: "doubleVal",
      studentCode: "function doubleVal(x) { return x * 2; }",
      referenceCode: "function doubleVal(x) { return x * 2; }",
      candidateInputsJson: JSON.stringify(tooMany),
    });
    expect(capped.parseOk).toBe(false);
    expect(capped.parseError).toContain("at most 20");
  });

  it("mathematically validates reasoning Teach-Back counterexamples instead of matching loose keywords (F-06)", async () => {
    const baseRate = getScenarioById("base-rate-neglect")!;
    const bogus = await runTeachBackVerification({
      scenarioId: "base-rate-neglect",
      misconceptionId: "m-base-rate-neglect",
      selectedBugOption: baseRate.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "group 1 and 2 rate 50% false cohort",
      explanation:
        "False positives from the healthy base rate overwhelm true positives in a 10000 cohort.",
    });
    expect(bogus.counterexampleVerified).toBe(false);
    expect(bogus.passed).toBe(false);

    const validBaseRate = await runTeachBackVerification({
      scenarioId: "base-rate-neglect",
      misconceptionId: "m-base-rate-neglect",
      selectedBugOption: baseRate.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "prevalence=0.005, accuracy=0.95, population=10000",
      explanation:
        "False positives from 9950 legitimate transactions overwhelm true fraud catches under a rare base rate.",
    });
    expect(validBaseRate.counterexampleVerified).toBe(true);
    expect(validBaseRate.passed).toBe(true);
    expect(validBaseRate.upgradedStatus).toBe("verified");

    const nonReversingSimpson = verifyReasoningTeachBackCounterexample(
      "simpsons-paradox",
      "m-aggregate-blindness",
      "Dept1: 9/10 vs 5/10; Dept2: 8/10 vs 4/10"
    );
    expect(nonReversingSimpson.verified).toBe(false);

    const validSimpson = verifyReasoningTeachBackCounterexample(
      "simpsons-paradox",
      "m-aggregate-blindness",
      "Dept1(easy): G1 90%(9/10) > G2 85%(85/100); Dept2(hard): G1 30%(30/100) > G2 20%(2/10)"
    );
    expect(validSimpson.verified).toBe(true);
  });
});

describe("48-Sample Reproducible Evaluation Benchmark", () => {
  it("loads verified precomputed snapshot matching engineVersion and datasetDigest (F-09)", () => {
    const snapshot = getPrecomputedBenchmarkSnapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.executionSource).toBe("snapshot");
    expect(snapshot?.engineVersion).toBe(BENCHMARK_ENGINE_VERSION);
    expect(snapshot?.datasetDigest).toBe(computeBenchmarkDatasetDigest());
    expect(snapshot?.sampleCount).toBe(48);
    expect(snapshot?.codeVmSampleCount).toBe(36);
    expect(snapshot?.reasoningMathSampleCount).toBe(12);
    expect(snapshot?.perScenario).toHaveLength(8);
    expect(snapshot?.faultline.answerLeakageRate).toBe(0);
    expect(snapshot?.faultline.codeVmCounterexampleValidity).toBe(100);
    expect(snapshot?.faultline.reasoningMathCounterexampleValidity).toBe(100);
  });

  it("achieves 0% answer leakage, separates VM vs math validity cleanly, and >=90% Precision@1 (F-08)", async () => {
    const report = await runFullBenchmark(true, { bypassCooldown: true });
    expect(report.executionSource).toBe("live");
    expect(report.sampleCount).toBe(48);
    expect(report.codeVmSampleCount).toBe(36);
    expect(report.reasoningMathSampleCount).toBe(12);
    expect(report.perScenario).toHaveLength(8);
    expect(report.faultline.answerLeakageRate).toBe(0);
    expect(report.faultline.verifiedCounterexampleValidity).toBe(100);
    expect(report.faultline.codeVmCounterexampleValidity).toBe(100);
    expect(report.faultline.reasoningMathCounterexampleValidity).toBe(100);
    expect(report.faultline.misconceptionPrecisionAt1).toBeGreaterThanOrEqual(90);
    expect(report.faultline.guardrailAdversarialDrafts).toBe(17);
    expect(report.faultline.guardrailAuditedRuns).toBe(48);
    expect(report.faultline.guardrailInterceptions).toBe(17);
    expect(report.baseline.answerLeakageRate).toBeGreaterThan(70);

    // 核实推理样本绝不冒充 vm-sandbox
    const reasoningCheck = await runDiagnosticPipeline({
      scenarioId: "base-rate-neglect",
      reasoningValue: 99,
    });
    expect(reasoningCheck.verifiedCounterexample?.verifiedBySandbox).toBe(false);
    expect(reasoningCheck.verifiedCounterexample?.verificationMethod).toBe(
      "deterministic-math"
    );
  });
});

describe("V2 Security & Evaluation Integrity Regression Suite (V2-01..V2-06)", () => {
  it("pins verified public IPs into lookup and rejects mixed/private DNS responses (V2-01)", async () => {
    const blocked = await resolvePinnedPublicAddresses(
      "rebind.example.com",
      async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]
    );
    expect(blocked).toBeNull();

    const okRecords = await resolvePinnedPublicAddresses(
      "api.example.com",
      async () => [{ address: "93.184.216.34", family: 4 }]
    );
    expect(okRecords).toEqual([{ address: "93.184.216.34", family: 4 }]);

    const pinnedLookup = createPinnedPublicLookup(okRecords!);
    await new Promise<void>((resolve, reject) => {
      pinnedLookup("api.example.com", {}, (err, address, family) => {
        try {
          expect(err).toBeNull();
          expect(address).toBe("93.184.216.34");
          expect(family).toBe(4);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });

  it("blocks spelled-out English numbers and localized comma decimals in reasoning guardrail (V2-02)", () => {
    expect(
      detectReasoningNumericLeak(
        "P(Disease | Positive) is nine point zero two percent.",
        9.02
      )
    ).not.toBeNull();
    expect(
      detectReasoningNumericLeak("The posterior is roughly 9,02 percent.", 9.02)
    ).not.toBeNull();
    expect(
      detectReasoningNumericLeak(
        "As a proportion, that equals zero point zero nine zero two.",
        9.02
      )
    ).not.toBeNull();
    expect(
      detectReasoningNumericLeak(
        "About ten out of one hundred ten positive tests are truly sick.",
        9.02
      )
    ).not.toBeNull();
    expect(
      detectReasoningNumericLeak(
        "Overall pooled recovery is eighty-eight point seven percent.",
        88.7
      )
    ).not.toBeNull();
    // 合法题干提示（87% / 92% 英文写法或千分位 10,000）绝不误杀
    expect(
      detectReasoningNumericLeak(
        "Notice eighty-seven percent vs ninety-two percent in the mild stratum across 10,000 cases.",
        88.7
      )
    ).toBeNull();
  });

  it("rejects non-explanations in Teach-Back while passing all curated ideal explanations (V2-03)", async () => {
    const baseRate = getScenarioById("base-rate-neglect")!;
    const bogusExplanation = await runTeachBackVerification({
      scenarioId: "base-rate-neglect",
      misconceptionId: "m-base-rate-neglect",
      selectedBugOption: baseRate.misconceptions[0].teachBack.correctOptions[0],
      counterexampleInput: "prevalence=0.005, accuracy=0.95, population=10000",
      explanation: "I do not understand the base rate and cannot explain it.",
    });
    expect(bogusExplanation.counterexampleVerified).toBe(true);
    expect(bogusExplanation.explanationRubricMatched).toBe(false);
    expect(bogusExplanation.explanationSufficient).toBe(false);
    expect(bogusExplanation.explanationVerificationMethod).toBe("heuristic-rubric");
    expect(bogusExplanation.passed).toBe(false);
    expect(bogusExplanation.upgradedStatus).toBe("fragile");

    // 确认全部 8 个场景下内置的 12 份理想解释全部通过启发式规则
    for (const sc of SCENARIO_CATALOG) {
      for (const m of sc.misconceptions) {
        const res = evaluateTeachBackExplanation(
          m.teachBack.idealExplanation,
          m.teachBack.keyPrincipleKeywords
        );
        expect(res.matched, `${sc.id}/${m.id}: ${res.feedback}`).toBe(true);
      }
    }
  });

  it("enforces streaming UTF-8 byte limits and JSON nesting caps (V2-04)", async () => {
    // 多字节 UTF-8 字符（每字符 3 字节）应按真实字节而非字符数截断
    const multiByteBody = JSON.stringify({ text: "中".repeat(40) });
    expect(multiByteBody.length).toBeLessThan(100);
    expect(Buffer.byteLength(multiByteBody, "utf-8")).toBeGreaterThan(120);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoded = new TextEncoder().encode(multiByteBody);
        controller.enqueue(encoded.slice(0, 60));
        controller.enqueue(encoded.slice(60));
        controller.close();
      },
    });
    const req = new Request("https://faultline.example/api/teach-back", {
      method: "POST",
      body: stream,
      // @ts-expect-error Node fetch duplex option for ReadableStream request body
      duplex: "half",
    });
    const limited = await readJsonBodyWithByteLimit(req, 100);
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.status).toBe(413);
    }

    expect(exceedsJsonNestingDepth([[[[[[[1]]]]]]], 6)).toBe(true);
    expect(exceedsJsonNestingDepth([[1, 3, 4], 6], 6)).toBe(false);
  });

  it("invalidates benchmark digest when counterexample content changes with same pool length (V2-05)", () => {
    const baselineDigest = computeBenchmarkDatasetDigest(SCENARIO_CATALOG);
    const mutatedCatalog = structuredClone(SCENARIO_CATALOG);
    mutatedCatalog[0].counterexamplePool[0].expected = 999;
    expect(mutatedCatalog[0].counterexamplePool.length).toBe(
      SCENARIO_CATALOG[0].counterexamplePool.length
    );
    const mutatedDigest = computeBenchmarkDatasetDigest(mutatedCatalog);
    expect(mutatedDigest).not.toBe(baselineDigest);
  });

  it("coalesces concurrent live benchmark refreshes and respects cooldown (V2-06)", async () => {
    const [a, b] = await Promise.all([
      runFullBenchmark(true, { bypassCooldown: true }),
      runFullBenchmark(true),
    ]);
    expect(a.generatedAt).toBe(b.generatedAt);
    expect(a.faultline.guardrailAdversarialDrafts).toBe(17);
    expect(a.faultline.guardrailAuditedRuns).toBe(48);
  });
});
