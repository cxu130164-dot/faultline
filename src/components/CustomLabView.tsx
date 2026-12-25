"use client";

import React, { useState } from "react";
import { AlertTriangle, Code2, Flame, Play, ShieldCheck } from "lucide-react";
import type { CustomDiagnoseResponse, LlmConfig } from "@/lib/engine/types";

interface Props {
  llmConfig?: LlmConfig;
}

const DEFAULT_STUDENT_CODE = `function maxSubarraySum(nums) {
  let best = 0;
  let cur = 0;
  for (const x of nums) {
    cur = Math.max(0, cur + x);
    best = Math.max(best, cur);
  }
  return best;
}`;

const DEFAULT_REFERENCE_CODE = `function maxSubarraySum(nums) {
  let best = nums[0];
  let cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);
    best = Math.max(best, cur);
  }
  return best;
}`;

const DEFAULT_INPUTS = `[
  [[1, -2, 3, 4]],
  [[-2, 1, -3, 4, -1, 2, 1]],
  [[-5]],
  [[-3, -2, -8]]
]`;

export function CustomLabView({ llmConfig }: Props) {
  const [title, setTitle] = useState("Kadane All-Negative Array Trap");
  const [functionName, setFunctionName] = useState("maxSubarraySum");
  const [studentAssumption, setStudentAssumption] = useState(
    "Initializing best = 0 cleanly handles empty prefixes, so Kadane's algorithm works for any non-empty array."
  );
  const [studentCode, setStudentCode] = useState(DEFAULT_STUDENT_CODE);
  const [referenceCode, setReferenceCode] = useState(DEFAULT_REFERENCE_CODE);
  const [candidateInputsJson, setCandidateInputsJson] = useState(DEFAULT_INPUTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CustomDiagnoseResponse | null>(null);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("/api/custom-diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          functionName,
          studentCode,
          referenceCode,
          candidateInputsJson,
          studentAssumption,
          llmConfig,
        }),
      });
      const data = (await resp.json().catch(() => null)) as
        | (CustomDiagnoseResponse & { error?: string })
        | null;
      if (!resp.ok || !data || !data.astReport) {
        throw new Error(
          data?.error ?? `Custom sandbox request failed (HTTP ${resp.status}).`
        );
      }
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network timeout while probing custom sandbox. Please retry."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <form
        onSubmit={handleRun}
        className="space-y-4 rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-5 lg:col-span-7"
      >
        <div className="flex items-center gap-2">
          <Code2 className="h-5 w-5 text-sky-400" />
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Custom Differential Sandbox &amp; AST Lab
            </h2>
            <p className="text-xs text-slate-400">
              Paste any JavaScript student function + reference oracle + probe inputs to automatically discover the smallest counterexample.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-slate-300">Problem Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-300">Function Name</label>
            <input
              value={functionName}
              onChange={(e) => setFunctionName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-300">
            Student Mental-Model Assumption
          </label>
          <input
            value={studentAssumption}
            onChange={(e) => setStudentAssumption(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-rose-300">
              Student Implementation (Suspected Bug)
            </label>
            <textarea
              rows={9}
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              className="code-editor mt-1 w-full rounded-xl border border-slate-700 bg-[#080c17] p-3 text-xs leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-emerald-300">
              Reference Oracle (Hidden from Student)
            </label>
            <textarea
              rows={9}
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              className="code-editor mt-1 w-full rounded-xl border border-slate-700 bg-[#080c17] p-3 text-xs leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-300">
            Probe Input Matrix (JSON array of argument arrays)
          </label>
          <textarea
            rows={4}
            value={candidateInputsJson}
            onChange={(e) => setCandidateInputsJson(e.target.value)}
            className="code-editor mt-1 w-full rounded-xl border border-slate-700 bg-[#080c17] p-3 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {loading ? "Running Differential Sandbox..." : "Probe & Discover Minimal Counterexample"}
        </button>
      </form>

      <div className="space-y-4 lg:col-span-5">
        {error && (
          <div className="rounded-2xl border border-rose-500/45 bg-rose-950/35 p-4 text-xs text-rose-200">
            <div className="flex items-center gap-2 font-semibold text-rose-300">
              <AlertTriangle className="h-4 w-4" />
              Custom Sandbox Request Error
            </div>
            <p className="mt-1">{error}</p>
          </div>
        )}
        {!result ? (
          <div className="rounded-2xl border border-dashed border-slate-700 bg-[#111827]/50 p-6 text-center text-xs text-slate-400">
            Click &ldquo;Probe &amp; Discover Minimal Counterexample&rdquo; to execute Acorn AST parsing + isolated VM differential testing on your custom function.
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-slate-800 bg-[#111827]/90 p-4">
              <h3 className="text-sm font-semibold text-slate-100">AST &amp; Execution Telemetry</h3>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#0b101d] p-2.5">
                  <div className="text-[11px] text-slate-400">Complexity</div>
                  <div className="font-mono text-base font-bold text-sky-300">
                    {result.astReport.cyclomaticComplexity}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0b101d] p-2.5">
                  <div className="text-[11px] text-slate-400">Inputs Probed</div>
                  <div className="font-mono text-base font-bold text-slate-100">
                    {result.testedCount}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0b101d] p-2.5">
                  <div className="text-[11px] text-slate-400">Divergences</div>
                  <div className="font-mono text-base font-bold text-rose-300">
                    {result.failingCount}
                  </div>
                </div>
              </div>
            </div>

            {!result.parseOk ? (
              <div className="rounded-2xl border border-amber-500/45 bg-amber-950/25 p-4 text-xs text-amber-200">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  Input / Syntax Validation Failed
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-amber-100/90">
                  {result.parseError ?? "Unable to parse code or probe input matrix."}
                </p>
              </div>
            ) : result.minimalCounterexample ? (
              <div className="rounded-2xl border border-rose-500/45 bg-[#14101d] p-4">
                <div className="flex items-center gap-2 text-rose-300">
                  <Flame className="h-4 w-4" />
                  <h3 className="text-sm font-semibold">Minimal Failing Counterexample</h3>
                </div>
                <div className="mt-2 space-y-1.5 font-mono text-xs">
                  <div className="text-slate-300">
                    Args: <span className="text-sky-300">{JSON.stringify(result.minimalCounterexample.args)}</span>
                  </div>
                  <div className="text-rose-300">
                    Student:{" "}
                    {result.minimalCounterexample.error ??
                      JSON.stringify(result.minimalCounterexample.actual)}
                  </div>
                  <div className="text-emerald-300">
                    Expected: {JSON.stringify(result.minimalCounterexample.expected)}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/20 p-4 text-xs text-emerald-200">
                <ShieldCheck className="mb-1 h-4 w-4 text-emerald-400" />
                Zero divergence across all tested inputs.
              </div>
            )}

            <div className="rounded-2xl border border-sky-500/35 bg-[#101829] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                Guardrailed Socratic Inquiry
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-100">
                {result.socraticPrompt}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
