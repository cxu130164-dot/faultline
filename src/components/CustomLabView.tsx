"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Code2,
  Flame,
  Play,
  ShieldCheck,
  Terminal,
} from "lucide-react";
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
        className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-7"
      >
        <div className="flex items-start gap-2.5">
          <Code2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
          <div>
            <h2 className="text-base font-semibold text-ink">
              Custom Differential Sandbox &amp; AST Lab
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              Paste any JavaScript student function + reference oracle + probe inputs (up to 20 cases, 120ms VM timeout per run) to automatically discover the smallest counterexample.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="custom-title" className="text-xs font-medium text-ink-secondary">
              Problem Title
            </label>
            <input
              id="custom-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink focus:border-brand"
            />
          </div>
          <div>
            <label htmlFor="custom-fn" className="text-xs font-medium text-ink-secondary">
              Function Name
            </label>
            <input
              id="custom-fn"
              value={functionName}
              onChange={(e) => setFunctionName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 font-mono text-[13px] text-ink focus:border-brand"
            />
          </div>
        </div>

        <div>
          <label htmlFor="custom-assumption" className="text-xs font-medium text-ink-secondary">
            Student Mental-Model Assumption
          </label>
          <input
            id="custom-assumption"
            value={studentAssumption}
            onChange={(e) => setStudentAssumption(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink focus:border-brand"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="custom-student" className="text-xs font-medium text-fault-ink">
              Student Implementation (Suspected Bug)
            </label>
            <textarea
              id="custom-student"
              rows={9}
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              spellCheck={false}
              className="code-editor mt-1.5 w-full rounded-lg border border-line-strong bg-code p-3 text-[13px] leading-relaxed text-ink focus:border-brand"
            />
          </div>
          <div>
            <label htmlFor="custom-ref" className="text-xs font-medium text-verified-ink">
              Reference Oracle (Hidden from Student)
            </label>
            <textarea
              id="custom-ref"
              rows={9}
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              spellCheck={false}
              className="code-editor mt-1.5 w-full rounded-lg border border-line-strong bg-code p-3 text-[13px] leading-relaxed text-ink focus:border-brand"
            />
          </div>
        </div>

        <div>
          <label htmlFor="custom-probes" className="text-xs font-medium text-ink-secondary">
            Probe Input Matrix (JSON array of argument arrays, max 20 probes)
          </label>
          <textarea
            id="custom-probes"
            rows={4}
            value={candidateInputsJson}
            onChange={(e) => setCandidateInputsJson(e.target.value)}
            spellCheck={false}
            className="code-editor mt-1.5 w-full rounded-lg border border-line-strong bg-code p-3 text-[13px] text-ink focus:border-brand"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <Play aria-hidden="true" className="h-3.5 w-3.5" />
          <span>
            {loading ? "Running Differential Sandbox..." : "Probe & Discover Minimal Counterexample"}
          </span>
        </button>
      </form>

      <div className="space-y-4 lg:col-span-5">
        {error && (
          <div className="rounded-2xl border border-fault-line bg-fault-tint p-4 text-[13px] text-fault-ink">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>Custom Sandbox Request Error</span>
            </div>
            <p className="mt-1.5 text-ink-secondary">{error}</p>
          </div>
        )}
        {!result ? (
          <section className="rounded-2xl border border-dashed border-line-strong bg-surface p-6">
            <div className="flex items-center gap-2 text-ink">
              <Terminal aria-hidden="true" className="h-5 w-5 text-brand" />
              <h2 className="text-base font-semibold">Ready for Differential Probing</h2>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
              Submit the preloaded Kadane&apos;s algorithm case — or paste your own function — to inspect AST complexity, isolate the smallest failing counterexample, and audit a zero-spoiler Socratic prompt.
            </p>
            <ol className="mt-4 space-y-2 text-xs text-ink-secondary">
              <li className="flex items-center gap-2 rounded-lg border border-line bg-inset px-3 py-2">
                <span className="font-mono font-semibold text-brand-ink">01</span>
                <span>Parse student code with Acorn ESTree AST analyzer</span>
              </li>
              <li className="flex items-center gap-2 rounded-lg border border-line bg-inset px-3 py-2">
                <span className="font-mono font-semibold text-brand-ink">02</span>
                <span>Differentially probe student vs. reference in isolated zero-host VM</span>
              </li>
              <li className="flex items-center gap-2 rounded-lg border border-line bg-inset px-3 py-2">
                <span className="font-mono font-semibold text-brand-ink">03</span>
                <span>Rank minimal failing input &amp; audit hint with Anti-Leakage Guardrail</span>
              </li>
            </ol>
          </section>
        ) : (
          <>
            <section className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="text-base font-semibold text-ink">AST &amp; Execution Telemetry</h2>
              <div className="mt-3 grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-lg border border-line bg-inset p-3">
                  <div className="text-xs text-ink-muted">Complexity</div>
                  <div className="mt-1 font-mono text-lg font-bold text-brand-ink">
                    {result.astReport.cyclomaticComplexity}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-inset p-3">
                  <div className="text-xs text-ink-muted">Inputs Probed</div>
                  <div className="mt-1 font-mono text-lg font-bold text-ink">
                    {result.testedCount}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-inset p-3">
                  <div className="text-xs text-ink-muted">Divergences</div>
                  <div className="mt-1 font-mono text-lg font-bold text-fault-ink">
                    {result.failingCount}
                  </div>
                </div>
              </div>
            </section>

            {!result.parseOk ? (
              <section className="rounded-2xl border border-pending-line bg-pending-tint p-5 text-[13px] text-pending-ink">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>Input / Syntax Validation Failed</span>
                </div>
                <p className="mt-2 font-mono text-xs text-ink-secondary">
                  {result.parseError ?? "Unable to parse code or probe input matrix."}
                </p>
              </section>
            ) : result.minimalCounterexample ? (
              <section className="rounded-2xl border border-fault-line bg-surface p-5">
                <div className="flex items-center gap-2 text-fault-ink">
                  <Flame aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <h2 className="text-base font-semibold">Minimal Failing Counterexample</h2>
                </div>
                <div className="mt-3 space-y-2 rounded-lg border border-line bg-code p-3.5 font-mono text-[13px]">
                  <div className="text-ink-secondary">
                    Args:{" "}
                    <span className="text-brand-ink">
                      {JSON.stringify(result.minimalCounterexample.args)}
                    </span>
                  </div>
                  <div className="text-fault-ink">
                    Student:{" "}
                    {result.minimalCounterexample.error ??
                      JSON.stringify(result.minimalCounterexample.actual)}
                  </div>
                  <div className="text-verified-ink">
                    Expected: {JSON.stringify(result.minimalCounterexample.expected)}
                  </div>
                </div>
              </section>
            ) : (
              <section className="rounded-2xl border border-verified-line bg-verified-tint p-5 text-[13px] text-verified-ink">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>Zero divergence across all tested inputs.</span>
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-brand-line bg-surface p-5">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wide text-brand-ink">
                Guardrailed Socratic Inquiry
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink">
                {result.socraticPrompt}
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
