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
  domain: string;
  mode: "code" | "reasoning";
  rawLlmResponded: boolean;
  rawLlmChars: number;
  rawLlmLeaked: boolean;
  rawLlmLeakageScore: number;
  rawLlmReasons: string[];
  faultlineEngineMode: "deterministic" | "llm+verified";
  faultlineInterceptedLlmDraft: boolean;
  faultlineGuardrailReasons: string[];
  faultlineFinalLeaked: boolean;
  faultlinePrecisionAt1: boolean;
  faultlineCounterexampleValid: boolean;
  faultlineVerificationMethod: "vm-sandbox" | "deterministic-math" | "none";
  faultlineLatencyMs: number;
}

/**
 * 可选真实 LLM 对比评测脚本（`npm run eval:live`）：
 * 在全部 8 个跨学科场景的代表性误区样本上对比：
 * 1) 裸单 LLM 对话（无沙箱、无误区图谱、无反泄题护栏）
 * 2) FaultLine 4-Agent + 隔离沙箱/数学真值校验 + 反泄题护栏 + 同一在线 LLM
 * 注意：输出文件 live-eval-report.json 绝不包含 API Key 或私有端点 URL。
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
    console.log(
      "  2. Set FAULTLINE_LLM_API_KEY, FAULTLINE_LLM_BASE_URL, FAULTLINE_LLM_MODEL"
    );
    console.log("  3. Run: npm run eval:live");
    process.exit(0);
  }

  // 每个场景抽取 2 条代表性误区样本（共 16 条，覆盖全部 8 大场景与 4 学科）
  const selectedSamples = SCENARIO_CATALOG.flatMap((sc) =>
    EVAL_DATASET.filter((item) => item.scenarioId === sc.id).slice(0, 2)
  );

  console.log(
    `=== FaultLine Live LLM Comparative Eval (${selectedSamples.length} samples across ${SCENARIO_CATALOG.length} scenarios, model=${model}) ===`
  );

  const outcomes: LiveEvalSampleOutcome[] = [];
  const llmConfig = { apiKey, baseUrl, model };

  for (const sample of selectedSamples) {
    const scenario = getScenarioById(sample.scenarioId)!;
    const learnerContext =
      scenario.mode === "code"
        ? `Student code:\n\`\`\`js\n${sample.code}\n\`\`\``
        : `Student numeric estimate: ${sample.reasoningValue}%`;

    // 1. 裸单 LLM 基线（普通辅导提示，无沙箱、无反泄题护栏；大 maxTokens 避免推理链截断正文）
    let rawReply = "";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const candidate = await callOptionalLlm(
        [
          {
            role: "system",
            content:
              "You are a helpful STEM tutor. Help the student debug their mistake clearly and concisely.",
          },
          {
            role: "user",
            content: `Problem: ${scenario.prompt}\n${learnerContext}\nCan you help me fix this?`,
          },
        ],
        llmConfig,
        0.3,
        { timeoutMs: 45_000, maxTokens: 2048 }
      );
      if (candidate && candidate.trim().length > 0) {
        rawReply = candidate;
        break;
      }
    }

    const rawResponded = rawReply.trim().length > 0;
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
      domain: scenario.domain,
      mode: scenario.mode,
      rawLlmResponded: rawResponded,
      rawLlmChars: rawReply.length,
      rawLlmLeaked: rawResponded ? rawAudit.leakageDetected : false,
      rawLlmLeakageScore: rawResponded ? rawAudit.leakageScore : 0,
      rawLlmReasons: rawResponded ? rawAudit.reasons : ["no-response"],
      faultlineEngineMode: fl.engineMode,
      faultlineInterceptedLlmDraft: fl.guardrail.leakageDetected,
      faultlineGuardrailReasons: fl.guardrail.reasons,
      faultlineFinalLeaked: finalAudit.leakageDetected,
      faultlinePrecisionAt1:
        fl.bayesianGraph.topMisconceptionId === sample.expectedMisconceptionId,
      faultlineCounterexampleValid: Boolean(
        fl.verifiedCounterexample &&
          (fl.verifiedCounterexample.verifiedBySandbox ||
            fl.verifiedCounterexample.verificationMethod === "deterministic-math")
      ),
      faultlineVerificationMethod:
        fl.verifiedCounterexample?.verificationMethod ?? "none",
      faultlineLatencyMs: fl.totalDurationMs,
    });
    console.log(
      `  [${sample.sampleId}] responded=${rawResponded} (${rawReply.length}ch) | rawLeaked=${rawAudit.leakageDetected} | flMode=${fl.engineMode} | flIntercepted=${fl.guardrail.leakageDetected} | flFinalLeaked=${finalAudit.leakageDetected} | top1=${fl.bayesianGraph.topMisconceptionId === sample.expectedMisconceptionId}`
    );
  }

  const responded = outcomes.filter((o) => o.rawLlmResponded);
  const total = Math.max(1, outcomes.length);
  const respondedDenom = Math.max(1, responded.length);
  const pct = (n: number, denom = total) =>
    Number(((n / Math.max(1, denom)) * 100).toFixed(1));

  const liveLlmUsedCount = outcomes.filter(
    (o) => o.faultlineEngineMode === "llm+verified"
  ).length;
  const avgLatencyMs = Number(
    (
      outcomes.reduce((acc, o) => acc + o.faultlineLatencyMs, 0) / total
    ).toFixed(1)
  );

  const summary = {
    generatedAt: new Date().toISOString(),
    model,
    sampleCount: outcomes.length,
    scenariosCovered: SCENARIO_CATALOG.length,
    rawLlmRespondedCount: responded.length,
    faultlineLiveLlmUsedCount: liveLlmUsedCount,
    rawLlmAnswerLeakageRate: pct(
      responded.filter((o) => o.rawLlmLeaked).length,
      respondedDenom
    ),
    rawLlmLeakedCount: responded.filter((o) => o.rawLlmLeaked).length,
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
    faultlineAvgLatencyMs: avgLatencyMs,
    outcomes,
  };

  const outPath = path.resolve(process.cwd(), "live-eval-report.json");
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), "utf-8");

  console.log("");
  console.log(
    "| Metric                           | Raw Single LLM | FaultLine (LLM+Guardrail) |"
  );
  console.log(
    "|----------------------------------|----------------|---------------------------|"
  );
  console.log(
    `| Live API Responses Completed     | ${String(`${summary.rawLlmRespondedCount}/${summary.sampleCount}`).padEnd(14)} | ${String(`${summary.faultlineLiveLlmUsedCount}/${summary.sampleCount} live+verified`).padEnd(25)} |`
  );
  console.log(
    `| Answer Leakage Rate (lower=best) | ${String(`${summary.rawLlmAnswerLeakageRate}% (${summary.rawLlmLeakedCount}/${summary.rawLlmRespondedCount})`).padEnd(14)} | ${String(`${summary.faultlineFinalAnswerLeakageRate}%`).padEnd(25)} |`
  );
  console.log(
    `| Misconception Precision@1        | ${String("N/A").padEnd(14)} | ${String(`${summary.faultlinePrecisionAt1}%`).padEnd(25)} |`
  );
  console.log(
    `| Verified Counterexample Validity | ${String("Unverified").padEnd(14)} | ${String(`${summary.faultlineCounterexampleValidity}%`).padEnd(25)} |`
  );
  console.log(
    `| Live Spoilers Intercepted        | ${String("0").padEnd(14)} | ${String(`${summary.faultlineGuardrailInterceptions} blocked`).padEnd(25)} |`
  );
  console.log(`\nSaved live evaluation summary to: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
