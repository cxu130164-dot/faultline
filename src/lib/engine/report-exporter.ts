import type { DiagnoseResponse, PublicScenarioSpec, ScenarioSpec } from "./types";

type ExportableScenario = Pick<
  ScenarioSpec | PublicScenarioSpec,
  "id" | "title" | "domain" | "mode" | "learningObjective"
>;

export interface DiagnosticExportPayload {
  schemaVersion: "1.0.0";
  generatedAt: string;
  scenario: {
    id: string;
    title: string;
    domain: ScenarioSpec["domain"];
    mode: ScenarioSpec["mode"];
    learningObjective: string;
  };
  summary: {
    engineMode: DiagnoseResponse["engineMode"];
    overallMastery: DiagnoseResponse["bayesianGraph"]["overallMastery"];
    illusionTriggered: boolean;
    surfaceTests: string;
    allVerifiedPass: boolean;
    teachBackVerifiedMisconceptions: string[];
    totalDurationMs: number;
  };
  astSignals: {
    signalId: string;
    label: string;
    line: number;
    snippet: string;
    confidence: number;
  }[];
  verifiedCounterexample: {
    label: string;
    args: unknown[];
    studentOutput: unknown;
    studentError?: string;
    expectedOutput: unknown;
    cognitiveConflictPrompt: string;
    candidatesEvaluated: number;
    candidatesRejected: number;
  } | null;
  bayesianMisconceptions: {
    id: string;
    code?: string;
    label: string;
    prior: number;
    posterior: number;
    status: string;
    evidenceTrail: string[];
  }[];
  guardrailAudit: {
    passed: boolean;
    leakageDetected: boolean;
    leakageScore: number;
    reasons: string[];
    scaffoldLevel: number;
    finalSafeResponse: string;
  };
  agentTrace: DiagnoseResponse["agentTrace"];
}

/**
 * 构建机器可读的 JSON 学习诊断报告载荷（支持前端下载与教学留档）
 */
export function buildDiagnosticReportJson(
  scenario: ExportableScenario,
  diagnosis: DiagnoseResponse,
  verifiedMisconceptionIds: string[] = []
): DiagnosticExportPayload {
  const verifiedSet = new Set(verifiedMisconceptionIds);
  const overallMastery =
    verifiedSet.size > 0 && diagnosis.allVerifiedPass
      ? "verified"
      : diagnosis.bayesianGraph.overallMastery;

  const misconceptions = diagnosis.bayesianGraph.nodes
    .filter((n) => n.kind === "misconception")
    .map((n) => ({
      id: n.id,
      code: n.code,
      label: n.label,
      prior: n.prior,
      posterior: verifiedSet.has(n.id) ? 0.04 : n.posterior,
      status: verifiedSet.has(n.id) ? "verified" : n.status,
      evidenceTrail: verifiedSet.has(n.id)
        ? [...n.evidenceTrail, "Verified via Stage 3 Teach-Back transfer challenge -> 4.0%"]
        : n.evidenceTrail,
    }));

  return {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    scenario: {
      id: scenario.id,
      title: scenario.title,
      domain: scenario.domain,
      mode: scenario.mode,
      learningObjective: scenario.learningObjective,
    },
    summary: {
      engineMode: diagnosis.engineMode,
      overallMastery,
      illusionTriggered: diagnosis.illusionTriggered,
      surfaceTests: `${diagnosis.surfacePassCount}/${diagnosis.surfaceTotalCount}`,
      allVerifiedPass: diagnosis.allVerifiedPass,
      teachBackVerifiedMisconceptions: [...verifiedSet],
      totalDurationMs: diagnosis.totalDurationMs,
    },
    astSignals: diagnosis.astReport?.signals ?? [],
    verifiedCounterexample: diagnosis.verifiedCounterexample
      ? {
          label: diagnosis.verifiedCounterexample.label,
          args: diagnosis.verifiedCounterexample.args,
          studentOutput: diagnosis.verifiedCounterexample.studentOutput,
          studentError: diagnosis.verifiedCounterexample.studentError,
          expectedOutput: diagnosis.verifiedCounterexample.expectedOutput,
          cognitiveConflictPrompt: diagnosis.verifiedCounterexample.cognitiveConflictPrompt,
          candidatesEvaluated: diagnosis.verifiedCounterexample.candidatesEvaluated,
          candidatesRejected: diagnosis.verifiedCounterexample.candidatesRejected,
        }
      : null,
    bayesianMisconceptions: misconceptions,
    guardrailAudit: {
      passed: diagnosis.guardrail.passed,
      leakageDetected: diagnosis.guardrail.leakageDetected,
      leakageScore: diagnosis.guardrail.leakageScore,
      reasons: diagnosis.guardrail.reasons,
      scaffoldLevel: diagnosis.guardrail.scaffoldLevel,
      finalSafeResponse: diagnosis.guardrail.finalSafeResponse,
    },
    agentTrace: diagnosis.agentTrace,
  };
}

/**
 * 构建适合学生复盘与教师归档的结构化 Markdown 诊断报告
 */
export function buildDiagnosticReportMarkdown(
  scenario: ExportableScenario,
  diagnosis: DiagnoseResponse,
  verifiedMisconceptionIds: string[] = []
): string {
  const payload = buildDiagnosticReportJson(
    scenario,
    diagnosis,
    verifiedMisconceptionIds
  );
  const lines: string[] = [];

  lines.push(`# FaultLine Learning Diagnostic Report`);
  lines.push("");
  lines.push(`- **Scenario**: ${payload.scenario.title} (\`${payload.scenario.id}\`)`);
  lines.push(`- **Domain / Mode**: \`${payload.scenario.domain}\` / \`${payload.scenario.mode}\``);
  lines.push(`- **Overall Mastery Status**: \`${payload.summary.overallMastery.toUpperCase()}\``);
  lines.push(`- **Surface Sample Tests**: ${payload.summary.surfaceTests}${payload.summary.illusionTriggered ? " (Right-Answer Illusion Exposed)" : ""}`);
  lines.push(`- **Pipeline Mode / Latency**: \`${payload.summary.engineMode}\` (${payload.summary.totalDurationMs} ms)`);
  lines.push(`- **Generated At**: ${payload.generatedAt}`);
  lines.push("");

  lines.push(`## 1. Learning Objective`);
  lines.push(payload.scenario.learningObjective);
  lines.push("");

  lines.push(`## 2. Sandbox-Verified Minimal Counterexample`);
  if (payload.verifiedCounterexample) {
    const ce = payload.verifiedCounterexample;
    lines.push(`- **Case**: ${ce.label}`);
    lines.push(`- **Input Args**: \`${JSON.stringify(ce.args)}\``);
    lines.push(
      `- **Learner Output**: \`${ce.studentError ? `ERROR: ${ce.studentError}` : JSON.stringify(ce.studentOutput)}\``
    );
    lines.push(`- **Deterministic Truth**: \`${JSON.stringify(ce.expectedOutput)}\``);
    lines.push(`- **Cognitive Conflict**: ${ce.cognitiveConflictPrompt}`);
    lines.push(
      `- **Verification**: Evaluated ${ce.candidatesEvaluated} candidates, rejected ${ce.candidatesRejected} non-diverging.`
    );
  } else {
    lines.push(
      `No divergent counterexamples detected. Learner survived all adversarial boundary checks (${payload.summary.overallMastery === "verified" ? "Verified Mastery via Teach-Back" : "Fragile Mastery pending Stage 3 Teach-Back"}).`
    );
  }
  lines.push("");

  lines.push(`## 3. Acorn AST Static Fault Signals`);
  if (payload.astSignals.length > 0) {
    lines.push(`| Line | Signal ID | Description | Snippet |`);
    lines.push(`|---|---|---|---|`);
    for (const sig of payload.astSignals) {
      const safeSnippet = sig.snippet.replace(/\|/g, "\\|");
      lines.push(`| L${sig.line} | \`${sig.signalId}\` | ${sig.label} | \`${safeSnippet}\` |`);
    }
  } else {
    lines.push(`No static misconception AST signatures triggered.`);
  }
  lines.push("");

  lines.push(`## 4. Bayesian Misconception Graph Posteriors (BKT-M)`);
  lines.push(`| Code | Misconception | Prior | Posterior | Status |`);
  lines.push(`|---|---|---|---|---|`);
  for (const m of payload.bayesianMisconceptions) {
    lines.push(
      `| \`${m.code ?? m.id}\` | ${m.label} | ${(m.prior * 100).toFixed(0)}% | ${(m.posterior * 100).toFixed(1)}% | \`${m.status}\` |`
    );
  }
  lines.push("");

  lines.push(`## 5. Socratic Inquiry & Anti-Leakage Guardrail Audit`);
  lines.push(`- **Scaffold Level**: L${payload.guardrailAudit.scaffoldLevel}/3`);
  lines.push(
    `- **Guardrail Verdict**: ${payload.guardrailAudit.leakageDetected ? `INTERCEPTED SPOILER (score=${payload.guardrailAudit.leakageScore})` : `CLEAN (score=${payload.guardrailAudit.leakageScore})`}`
  );
  if (payload.guardrailAudit.reasons.length > 0) {
    lines.push(`- **Interception Reasons**: ${payload.guardrailAudit.reasons.join("; ")}`);
  }
  lines.push(`- **Safe Socratic Prompt**:`);
  lines.push(`  > ${payload.guardrailAudit.finalSafeResponse}`);
  lines.push("");

  lines.push(`## 6. 4-Agent Orchestration Trace`);
  lines.push(`| Step | Agent | Status | Latency | Summary |`);
  lines.push(`|---|---|---|---|---|`);
  for (const step of payload.agentTrace) {
    const safeOut = step.outputSummary.replace(/\|/g, "\\|");
    lines.push(
      `| ${step.stepIndex} | ${step.agentName} | \`${step.status}\` | ${step.durationMs}ms | ${safeOut} |`
    );
  }
  lines.push("");

  return lines.join("\n");
}
