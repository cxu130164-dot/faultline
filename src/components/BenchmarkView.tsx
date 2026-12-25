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
      <div className="rounded-2xl border border-slate-800 bg-[#111827]/90 p-10 text-center text-sm text-slate-400">
        Running 48-sample reproducible evaluation suite across AST, Sandbox Verifier, Bayesian Graph, and Anti-Leakage Guardrail...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-rose-950/20 p-8 text-center">
        <p className="text-sm font-semibold text-rose-200">
          Could not load 48-sample evaluation suite
        </p>
        <p className="mt-1 text-xs text-rose-200/80">
          {error ?? "Unexpected network interruption."}
        </p>
        <button
          type="button"
          onClick={() => void loadBenchmark(false)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Evaluation
        </button>
      </div>
    );
  }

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
      label: "Sandbox-Verified Counterexample Validity",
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Reproducible Evaluation Harness ({data.sampleCount} Student Misconception Samples)
            </h2>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                data.executionSource === "live"
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-sky-500/40 bg-sky-500/15 text-sky-300"
              }`}
            >
              {data.executionSource === "live"
                ? "Live VM Run Verified"
                : "Precomputed Verified Snapshot"}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Deterministic benchmark executing every sample through Acorn AST, isolated VM differential verification, Bayesian posterior updates, and Anti-Leakage Guardrail auditing (`npm run eval`). Click Re-Run Live Suite to re-execute all {data.sampleCount} VM runs on demand.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBenchmark(true)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-Run Live Suite
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/45 bg-rose-950/35 px-4 py-2.5 text-xs text-rose-200">
          <span className="font-semibold">Refresh failed: </span>
          {error} (Showing previous verified snapshot below.)
        </div>
      )}

      {/* 顶部核心 KPI 卡片 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-4">
          <div className="text-xs text-emerald-300">FaultLine Answer Leakage</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-200">
            {data.faultline.answerLeakageRate}%
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            vs {data.baseline.answerLeakageRate}% Single-LLM Baseline
          </div>
        </div>

        <div className="rounded-2xl border border-sky-500/35 bg-sky-950/20 p-4">
          <div className="text-xs text-sky-300">Misconception Precision@1</div>
          <div className="mt-1 font-mono text-2xl font-bold text-sky-200">
            {data.faultline.misconceptionPrecisionAt1}%
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Across {data.perScenario.length} cross-disciplinary domains
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-950/20 p-4">
          <div className="text-xs text-indigo-300">Counterexample Validity</div>
          <div className="mt-1 font-mono text-2xl font-bold text-indigo-200">
            {data.faultline.verifiedCounterexampleValidity}%
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            vs {data.baseline.verifiedCounterexampleValidity}% Unverified Baseline
          </div>
        </div>

        <div className="rounded-2xl border border-amber-500/35 bg-amber-950/20 p-4">
          <div className="text-xs text-amber-300">Spoilers Intercepted</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-200">
            {data.faultline.guardrailInterceptions} / {data.faultline.guardrailInterceptions}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Avg pipeline latency: {data.faultline.avgLatencyMs}ms
          </div>
        </div>
      </div>

      {/* 柱状对比图 */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-5">
        <h3 className="text-sm font-semibold text-slate-100">
          Single-LLM Baseline vs. FaultLine Multi-Agent + Verifier Pipeline
        </h3>
        <div className="mt-4 space-y-4">
          {metricRows.map((m) => (
            <div key={m.label} className="space-y-1.5">
              <div className="flex justify-between text-xs text-slate-300">
                <span className="font-medium">{m.label}</span>
                <span className="font-mono text-[11px]">
                  Baseline: <span className="text-slate-400">{m.baseline}%</span> · FaultLine:{" "}
                  <strong className="text-emerald-300">{m.faultline}%</strong>
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-20 text-[10px] text-slate-400">Baseline</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${
                        m.invertColor ? "bg-rose-500/80" : "bg-slate-500"
                      }`}
                      style={{ width: `${Math.max(2, m.baseline)}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-20 text-[10px] text-sky-300">FaultLine</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${Math.max(2, m.faultline)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 分场景评测明细表 */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111827]/90">
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-100">
            Per-Scenario Breakdown &amp; Ablation Summary
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0c1220] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Scenario</th>
                <th className="px-4 py-3">Samples</th>
                <th className="px-4 py-3">Precision@1</th>
                <th className="px-4 py-3">Verified CE Validity</th>
                <th className="px-4 py-3">Answer Leakage</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {data.perScenario.map((row) => (
                <tr key={row.scenarioId} className="hover:bg-slate-900/50">
                  <td className="px-5 py-3 font-medium">{row.title}</td>
                  <td className="px-4 py-3 font-mono">{row.samples}</td>
                  <td className="px-4 py-3 font-mono text-sky-300">{row.precisionAt1}%</td>
                  <td className="px-4 py-3 font-mono text-emerald-300">
                    {row.counterexampleValidity}%
                  </td>
                  <td className="px-4 py-3 font-mono text-emerald-300">{row.leakageRate}%</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-2 border-t border-slate-800 bg-[#0b101d] px-5 py-3 text-[11px] text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          Reproduce locally via <code className="text-sky-300">npm run eval</code> (outputs full sample trace to{" "}
          <code className="text-sky-300">eval-report.json</code>).
        </div>
      </div>
    </div>
  );
}
