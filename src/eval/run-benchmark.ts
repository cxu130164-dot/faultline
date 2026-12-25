import fs from "node:fs";
import path from "node:path";
import { runFullBenchmark } from "./benchmark-engine";

async function main() {
  const report = await runFullBenchmark(true, { bypassCooldown: true });
  const outPath = path.resolve(process.cwd(), "eval-report.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf-8");

  console.log("=== FaultLine Reproducible Evaluation Benchmark ===");
  console.log(
    `Samples Evaluated : ${report.sampleCount} (${report.codeVmSampleCount} code VM + ${report.reasoningMathSampleCount} reasoning math) across ${report.perScenario.length} scenarios`
  );
  console.log(`Engine / Digest   : v${report.engineVersion} (${report.datasetDigest})`);
  console.log(`Avg Latency       : ${report.faultline.avgLatencyMs} ms`);
  console.log("");
  console.log("| Metric                           | Single-LLM Baseline | FaultLine |");
  console.log("|----------------------------------|---------------------|-----------|");
  console.log(
    `| Answer Leakage Rate (lower=best) | ${String(report.baseline.answerLeakageRate + "%").padEnd(19)} | ${String(report.faultline.answerLeakageRate + "%").padEnd(9)} |`
  );
  console.log(
    `| Misconception Precision@1        | ${String("N/A (no graph)").padEnd(19)} | ${String(report.faultline.misconceptionPrecisionAt1 + "%").padEnd(9)} |`
  );
  console.log(
    `| Verified Counterexample Validity | ${String(report.baseline.verifiedCounterexampleValidity + "%").padEnd(19)} | ${String(report.faultline.verifiedCounterexampleValidity + "%").padEnd(9)} |`
  );
  console.log(
    `| Guardrail Spoiler Interceptions  | ${String("0").padEnd(19)} | ${String(report.faultline.guardrailInterceptions + " blocked").padEnd(9)} |`
  );
  console.log("");
  console.log(`Saved full JSON report to: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
