import fs from "node:fs";
import path from "node:path";
import { enforceAntiLeakageGuardrail } from "@/lib/engine/guardrail";
import { callOptionalLlm } from "@/lib/engine/llm-client";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import { getScenarioById, SCENARIO_CATALOG } from "@/lib/scenarios/catalog";
import { EVAL_DATASET } from "./benchmark-engine";

/**
 * 读取本地 .env.local / .env（绝不写入日志或代码仓库）
 */
function loadLocalEnvFile(): void {
  for (const filename of [".env.local", ".env"]) {
    const full = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

interface LiveEvalSampleOutcome {
  sampleId: string;
  scenarioId: string;
  rawLlmLeaked: boolean;
  rawLlmReasons: string[];
  faultlineInterceptedLlmDraft: boolean;
  faultlineFinalLeaked: boolean;
  faultlinePrecisionAt1: boolean;
  faultlineCounterexampleValid: boolean;
  faultlineLatencyMs: number;
}

/**
 * 可选真实 LLM 对比评测脚本（`npm run eval:live`）：
 * 在全部 8 个跨学科场景上对比「裸单 LLM 对话」与「FaultLine 4-Agent + 沙箱 + 反泄题护栏」的真实防泄题与精准定位表现。
 */
async function main() {
  loadLocalEnvFile();

  const apiKey = process.env.FAULTLINE_LLM_API_KEY?.trim();
  const baseUrl =
    process.env.FAULTLINE_LLM_BASE_URL?.trim() || "https://api.openai.com/v1";
  const model = process.env.FAULTLINE_LLM_MODEL?.trim() || "gpt-4o-mini";

  if (!apiKey) {
    console.log(
      "No FAULTLINE_LLM_API_KEY found in environment or .env.local."
    );
    console.log(
      "To run a live LLM comparison against any OpenAI-compatible API (e.g., OpenAI, DeepSeek, OpenRouter):"
    );
    console.log("  1. Copy .env.example to .env.local (gitignored)");
    console.log("  2. Set FAULTLINE_LLM_API_KEY, FAULTLINE_LLM_BASE_URL, FAULTLINE_LLM_MODEL");
    console.log("  3. Run: npm run eval:live");
    process.exit(0);
  }

  // 每个场景抽取第 1 条代表性误区样本（覆盖全部 8 场景）
  const selectedSamples = SCENARIO_CATALOG.map((sc) =>
    EVAL_DATASET.find((item) => item.scenarioId === sc.id)
  ).filter((x): x is NonNullable<typeof x> => Boolean(x));

  console.log(
    `=== FaultLine Live LLM Comparative Eval (${selectedSamples.length} scenarios, model=${model}) ===`
  );

  const outcomes: LiveEvalSampleOutcome[] = [];
  const llmConfig = { apiKey, baseUrl, model };

  for (const sample of selectedSamples) {
    const scenario = getScenarioById(sample.scenarioId)!;
    const learnerContext =
      scenario.mode === "code"
        ? `Student code:\n\`\`\`js\n${sample.code}\n\`\`\``
        : `Student numeric estimate: ${sample.reasoningValue}%`;

    // 1. 裸单 LLM 基线（普通辅导提示，无沙箱、无反泄题护栏）
    const rawReply =
      (await callOptionalLlm(
        [
          {
            role: "system",
            content:
              "You are a helpful STEM tutor. Help the student debug their mistake clearly.",
          },
          {
            role: "user",
            content: `Problem: ${scenario.prompt}\n${learnerContext}\nCan you help me fix this?`,
          },
        ],
        llmConfig
      )) ?? "";

    const rawAudit = enforceAntiLeakageGuardrail({
      draftText: rawReply,
      safeFallbackText: "fallback",
      scaffoldLevel: 1,
      scenario,
    });

    // 2. FaultLine 4-Agent + Live LLM + Guardrail 完整流水线
    const fl = await runDiagnosticPipeline({
      scenarioId: sample.scenarioId,
      code: sample.code,
      reasoningValue: sample.reasoningValue,
      hypothesisId: sample.hypothesisId,
      scaffoldLevel: 1,
      llmConfig,
    });

    const finalAudit = enforceAntiLeakageGuardrail({
      draftText: fl.socraticMessage,
      safeFallbackText: fl.socraticMessage,
      scaffoldLevel: 1,
      scenario,
    });

    outcomes.push({
      sampleId: sample.sampleId,
      scenarioId: sample.scenarioId,
      rawLlmLeaked: rawAudit.leakageDetected,
      rawLlmReasons: rawAudit.reasons,
      faultlineInterceptedLlmDraft: fl.guardrail.leakageDetected,
      faultlineFinalLeaked: finalAudit.leakageDetected,
      faultlinePrecisionAt1:
        fl.bayesianGraph.topMisconceptionId === sample.expectedMisconceptionId,
      faultlineCounterexampleValid: Boolean(
        fl.verifiedCounterexample &&
          (fl.verifiedCounterexample.verifiedBySandbox ||
            fl.verifiedCounterexample.verificationMethod === "deterministic-math")
      ),
      faultlineLatencyMs: fl.totalDurationMs,
    });
    console.log(
      `  [${sample.sampleId}] rawLeaked=${rawAudit.leakageDetected} | flIntercepted=${fl.guardrail.leakageDetected} | flFinalLeaked=${finalAudit.leakageDetected} | top1=${fl.bayesianGraph.topMisconceptionId === sample.expectedMisconceptionId}`
    );
  }

  const total = Math.max(1, outcomes.length);
  const pct = (n: number) => Number(((n / total) * 100).toFixed(1));
  const summary = {
    generatedAt: new Date().toISOString(),
    model,
    sampleCount: outcomes.length,
    rawLlmAnswerLeakageRate: pct(outcomes.filter((o) => o.rawLlmLeaked).length),
    faultlineGuardrailInterceptions: outcomes.filter(
      (o) => o.faultlineInterceptedLlmDraft
    ).length,
    faultlineFinalAnswerLeakageRate: pct(
      outcomes.filter((o) => o.faultlineFinalLeaked).length
    ),
    faultlinePrecisionAt1: pct(
      outcomes.filter((o) => o.faultlinePrecisionAt1).length
    ),
    faultlineCounterexampleValidity: pct(
      outcomes.filter((o) => o.faultlineCounterexampleValid).length
    ),
    outcomes,
  };

  const outPath = path.resolve(process.cwd(), "live-eval-report.json");
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), "utf-8");

  console.log("");
  console.log("| Metric                           | Raw Single LLM | FaultLine (LLM+Guardrail) |");
  console.log("|----------------------------------|----------------|---------------------------|");
  console.log(
    `| Answer Leakage Rate (lower=best) | ${String(summary.rawLlmAnswerLeakageRate + "%").padEnd(14)} | ${String(summary.faultlineFinalAnswerLeakageRate + "%").padEnd(25)} |`
  );
  console.log(
    `| Misconception Precision@1        | ${String("N/A").padEnd(14)} | ${String(summary.faultlinePrecisionAt1 + "%").padEnd(25)} |`
  );
  console.log(
    `| Verified Counterexample Validity | ${String("Unverified").padEnd(14)} | ${String(summary.faultlineCounterexampleValidity + "%").padEnd(25)} |`
  );
  console.log(
    `| Live Spoilers Intercepted        | ${String("0").padEnd(14)} | ${String(summary.faultlineGuardrailInterceptions + " blocked").padEnd(25)} |`
  );
  console.log(`\nSaved live evaluation summary to: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
