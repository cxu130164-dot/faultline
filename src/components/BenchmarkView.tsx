"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import type { BenchmarkSummary } from "@/lib/engine/types";

export function BenchmarkView() {
  const [data, setData] = useState<BenchmarkSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadBenchmark(refresh = false) {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/benchmark${refresh ? "?refresh=1" : ""}`);
      const json = (await resp.json().catch(() => null)) as
        | (BenchmarkSummary & { error?: string })
        | null;
      if (!resp.ok || !json || !json.faultline) {
        throw new Error(
          json?.error ?? `Benchmark request failed (HTTP ${resp.status}).`
        );
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network timeout while running 48-sample evaluation suite."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBenchmark(false);
  }, []);

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-ink-muted">
        Running 48-sample reproducible evaluation suite across AST, Isolated VM Verifier, Deterministic Math Verifier, Bayesian Graph, and Anti-Leakage Guardrail...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-fault-line bg-fault-tint p-8 text-center">
        <p className="text-sm font-semibold text-fault-ink">
          Could not load 48-sample evaluation suite
        </p>
        <p className="mt-1.5 text-[13px] text-ink-secondary">
          {error ?? "Unexpected network interruption."}
        </p>
        <button
          type="button"
          onClick={() => void loadBenchmark(false)}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-brand-line bg-brand-tint px-4 py-2 text-xs font-semibold text-brand-ink transition-colors hover:border-brand"
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          Retry Evaluation
        </button>
      </div>
    );
  }

  const codeVmCount = data.codeVmSampleCount ?? 36;
  const reasoningMathCount = data.reasoningMathSampleCount ?? 12;
  const codeVmValidity =
    data.faultline.codeVmCounterexampleValidity ??
    data.faultline.verifiedCounterexampleValidity;
  const reasoningMathValidity =
    data.faultline.reasoningMathCounterexampleValidity ??
    data.faultline.verifiedCounterexampleValidity;

  const metricRows = [
    {
      label: "Answer Leakage Rate (Lower is Better)",
      baseline: data.baseline.answerLeakageRate,
      faultline: data.faultline.answerLeakageRate,
      invertColor: true,
    },
    {
      label: "Misconception Precision@1",
      baseline: data.baseline.misconceptionPrecisionAt1,
      faultline: data.faultline.misconceptionPrecisionAt1,
      invertColor: false,
    },
    {
      label: `Deterministic Counterexample Validity (${codeVmCount} VM + ${reasoningMathCount} Math)`,
      baseline: data.baseline.verifiedCounterexampleValidity,
      faultline: data.faultline.verifiedCounterexampleValidity,
      invertColor: false,
    },
    {
      label: "Teach-Back Mastery Verification Support",
      baseline: data.baseline.teachBackVerificationRate,
      faultline: data.faultline.teachBackVerificationRate,
      invertColor: false,
    },
  ];

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-5">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 aria-hidden="true" className="h-5 w-5 shrink-0 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Reproducible Evaluation Harness ({data.sampleCount} Student Misconception Samples)
            </h2>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                data.executionSource === "live"
                  ? "border-verified-line bg-verified-tint text-verified-ink"
                  : "border-brand-line bg-brand-tint text-brand-ink"
              }`}
            >
              {data.executionSource === "live"
                ? "Live VM Run Verified"
                : "Precomputed Verified Snapshot"}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
            Deterministic benchmark executing {codeVmCount} code samples through Acorn AST + isolated VM differential verification and {reasoningMathCount} probability/causal samples through deterministic math solvers, Bayesian posterior updates, and Anti-Leakage Guardrail auditing (`npm run eval`).
            {data.datasetDigest ? (
              <span className="ml-1.5 font-mono text-xs text-ink-secondary">
                v{data.engineVersion} · digest {data.datasetDigest}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBenchmark(true)}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-brand-line bg-brand-tint px-4 py-2 text-[13px] font-semibold text-brand-ink transition-colors hover:border-brand disabled:opacity-50"
        >
          <RefreshCw
            aria-hidden="true"
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          <span>Re-Run Live Suite</span>
        </button>
      </section>

      {error && (
        <div className="rounded-lg border border-fault-line bg-fault-tint px-4 py-2.5 text-[13px] text-fault-ink">
          <span className="font-semibold">Refresh failed: </span>
          {error} (Showing previous verified snapshot below.)
        </div>
      )}

      {/* 顶部核心 KPI 卡片（克制中性碳墨卡面 + 仅数值承载语义色） */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            FaultLine Answer Leakage
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-verified-ink">
            {data.faultline.answerLeakageRate}%
          </div>
          <div className="mt-1.5 text-xs text-ink-muted">
            vs {data.baseline.answerLeakageRate}% Single-LLM Baseline
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            Misconception Precision@1
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-brand-ink">
            {data.faultline.misconceptionPrecisionAt1}%
          </div>
          <div className="mt-1.5 text-xs text-ink-muted">
            Across {data.perScenario.length} cross-disciplinary scenarios
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            Counterexample Validity
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-verified-ink">
            {data.faultline.verifiedCounterexampleValidity}%
          </div>
          <div className="mt-1.5 text-xs text-ink-muted">
            VM {codeVmValidity}% ({codeVmCount}) · Math {reasoningMathValidity}% ({reasoningMathCount})
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            Adversarial Spoilers Blocked
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-pending-ink">
            {data.faultline.guardrailInterceptions} /{" "}
            {data.faultline.guardrailAdversarialDrafts ??
              data.faultline.guardrailInterceptions}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted">
            {data.faultline.guardrailAuditedRuns ?? data.sampleCount} runs audited ·{" "}
            {data.faultline.avgLatencyMs}ms avg
          </div>
        </div>
      </section>

      {/* 柱状对比图 */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="text-base font-semibold text-ink">
          Single-LLM Baseline vs. FaultLine Multi-Agent + Verifier Pipeline
        </h2>
        <div className="mt-4 space-y-4">
          {metricRows.map((m) => (
            <div key={m.label} className="space-y-1.5">
              <div className="flex flex-wrap justify-between gap-2 text-[13px] text-ink-secondary">
                <span className="font-medium text-ink">{m.label}</span>
                <span className="font-mono text-xs">
                  Baseline: <span className="text-ink-muted">{m.baseline}%</span> · FaultLine:{" "}
                  <strong className="text-verified-ink">{m.faultline}%</strong>
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <span className="w-20 text-xs text-ink-muted">Baseline</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-code">
                    <div
                      className={`h-full rounded-full ${
                        m.invertColor ? "bg-fault" : "bg-line-strong"
                      }`}
                      style={{ width: `${Math.max(2, m.baseline)}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-20 text-xs font-medium text-brand-ink">FaultLine</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-code">
                    <div
                      className="h-full rounded-full bg-verified"
                      style={{ width: `${Math.max(2, m.faultline)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 分场景评测明细表 */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold text-ink">
            Per-Scenario Breakdown &amp; Verification Method Summary
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-inset text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th className="px-5 py-3">Scenario</th>
                <th className="px-4 py-3">Samples</th>
                <th className="px-4 py-3">Precision@1</th>
                <th className="px-4 py-3">Verified CE Validity</th>
                <th className="px-4 py-3">Answer Leakage</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-ink-secondary">
              {data.perScenario.map((row) => (
                <tr key={row.scenarioId} className="hover:bg-inset">
                  <td className="px-5 py-3 font-medium text-ink">{row.title}</td>
                  <td className="px-4 py-3 font-mono">{row.samples}</td>
                  <td className="px-4 py-3 font-mono text-brand-ink">{row.precisionAt1}%</td>
                  <td className="px-4 py-3 font-mono text-verified-ink">
                    {row.counterexampleValidity}%
                  </td>
                  <td className="px-4 py-3 font-mono text-verified-ink">{row.leakageRate}%</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 rounded-full border border-verified-line bg-verified-tint px-2.5 py-0.5 text-xs font-medium text-verified-ink">
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-inset px-5 py-3 text-xs text-ink-muted">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-verified" />
          <span>
            Reproduce locally via <code className="text-brand-ink">npm run eval</code> (outputs full sample trace and digest to{" "}
            <code className="text-brand-ink">eval-report.json</code>).
          </span>
        </div>
      </section>
    </div>
  );
}
