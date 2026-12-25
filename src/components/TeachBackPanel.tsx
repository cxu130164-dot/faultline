"use client";

import React, { useState } from "react";
import { Award, CheckCircle2, GraduationCap, Play, XCircle } from "lucide-react";
import type {
  LlmConfig,
  PublicMisconceptionSpec,
  PublicScenarioSpec,
  TeachBackResponse,
} from "@/lib/engine/types";

interface Props {
  scenario: PublicScenarioSpec;
  misconception: PublicMisconceptionSpec;
  unlocked: boolean;
  llmConfig?: LlmConfig;
  onVerified: (misconceptionId: string) => void;
}

export function TeachBackPanel({
  scenario,
  misconception,
  unlocked,
  llmConfig,
  onVerified,
}: Props) {
  const tb = misconception.teachBack;

  const [selectedOption, setSelectedOption] = useState<string>("");
  const [counterexampleInput, setCounterexampleInput] = useState<string>(
    tb.sampleCounterexampleInput
  );
  const [explanation, setExplanation] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeachBackResponse | null>(null);

  React.useEffect(() => {
    setSelectedOption("");
    setCounterexampleInput(tb.sampleCounterexampleInput);
    setExplanation("");
    setError(null);
    setResult(null);
  }, [misconception.id, tb.sampleCounterexampleInput]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("/api/teach-back", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenarioId: scenario.id,
          misconceptionId: misconception.id,
          selectedBugOption: selectedOption,
          counterexampleInput,
          explanation,
          llmConfig,
        }),
      });
      const payload = (await resp.json().catch(() => null)) as
        | (TeachBackResponse & { error?: string })
        | null;
      if (!resp.ok || !payload || typeof payload.passed !== "boolean") {
        throw new Error(
          payload?.error ?? `Verification request failed (HTTP ${resp.status}). Please retry.`
        );
      }
      setResult(payload);
      if (payload.passed) {
        onVerified(misconception.id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network timeout while contacting apprentice sandbox. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      className={`rounded-2xl border p-5 transition-colors ${
        result?.passed
          ? "border-verified-line bg-verified-tint"
          : unlocked
            ? "border-pending-line bg-surface"
            : "border-line bg-surface"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <GraduationCap
            aria-hidden="true"
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              result?.passed
                ? "text-verified"
                : unlocked
                  ? "text-pending"
                  : "text-ink-muted"
            }`}
          />
          <div>
            <h2 className="text-base font-semibold text-ink">
              Stage 3 · Teach-Back Transfer Verification
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              Catch {tb.apprenticeName}&apos;s hidden bug &amp; break it with a verified counterexample to upgrade{" "}
              <span className="text-pending-ink">Fragile</span> →{" "}
              <span className="text-verified-ink">Verified Mastery</span>.
            </p>
          </div>
        </div>
        {result?.passed ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-verified-line bg-verified-tint px-3 py-1 text-xs font-semibold text-verified-ink">
            <Award aria-hidden="true" className="h-3.5 w-3.5" />
            Verified Mastery Earned
          </span>
        ) : unlocked ? (
          <span className="rounded-full border border-pending-line bg-pending-tint px-2.5 py-1 text-xs font-medium text-pending-ink">
            Ready to Verify
          </span>
        ) : (
          <span className="rounded-full border border-line-strong bg-inset px-2.5 py-1 text-xs text-ink-muted">
            Practice Available (Best after Stage 1–2)
          </span>
        )}
      </div>

      {/* AI 学徒的错误宣称与代码 */}
      <div className="mt-3.5 rounded-lg border border-line bg-inset p-3.5">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-ink">
          {tb.apprenticeName} says:
        </p>
        <p className="mt-1.5 text-[13px] italic leading-relaxed text-ink">
          &ldquo;{tb.apprenticeClaim}&rdquo;
        </p>
        {tb.apprenticeCode && (
          <pre className="mt-2.5 overflow-x-auto rounded-lg border border-line bg-code p-3 text-xs leading-relaxed text-ink-secondary">
            {tb.apprenticeCode}
          </pre>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <fieldset>
          <legend className="block text-[13px] font-medium text-ink">
            1. Pinpoint {tb.apprenticeName}&apos;s exact misconception:
          </legend>
          <div className="mt-2 space-y-2">
            {tb.options.map((opt) => (
              <label
                key={opt}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] transition-colors ${
                  selectedOption === opt
                    ? "border-brand bg-brand-tint text-ink"
                    : "border-line bg-inset text-ink-secondary hover:border-line-strong"
                }`}
              >
                <input
                  type="radio"
                  name={`tb-opt-${misconception.id}`}
                  checked={selectedOption === opt}
                  onChange={() => setSelectedOption(opt)}
                  className="mt-1 accent-brand"
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label
            htmlFor={`tb-ce-${misconception.id}`}
            className="block text-[13px] font-medium text-ink"
          >
            2. Enter a minimal counterexample to break {tb.apprenticeName}:
          </label>
          <input
            id={`tb-ce-${misconception.id}`}
            type="text"
            value={counterexampleInput}
            onChange={(e) => setCounterexampleInput(e.target.value)}
            placeholder={tb.sampleCounterexampleInput}
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 font-mono text-[13px] text-ink placeholder:text-ink-muted focus:border-brand"
          />
          <p className="mt-1.5 text-xs text-ink-muted">
            {scenario.mode === "code"
              ? `Pass JSON argument array for ${tb.functionName ?? scenario.functionName}, e.g. ${tb.sampleCounterexampleInput}`
              : `Provide structured numeric parameters verified mathematically, e.g. ${tb.sampleCounterexampleInput}`}
          </p>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`tb-exp-${misconception.id}`}
              className="block text-[13px] font-medium text-ink"
            >
              3. Explain the underlying principle in 1–2 sentences:
            </label>
            <button
              type="button"
              onClick={() => {
                setSelectedOption(tb.demoSampleOption);
                setCounterexampleInput(tb.sampleCounterexampleInput);
                setExplanation(tb.demoIdealExplanation);
              }}
              className="rounded-lg px-2 py-0.5 text-xs font-medium text-brand-ink transition-colors hover:text-brand"
            >
              Fill sample solution (demo)
            </button>
          </div>
          <textarea
            id={`tb-exp-${misconception.id}`}
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Explain WHY this counterexample disproves the apprentice's mental model..."
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-muted focus:border-brand"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !selectedOption || !counterexampleInput.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-verified px-4 py-2.5 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play aria-hidden="true" className="h-3.5 w-3.5" />
          <span>
            {loading
              ? "Verifying Against Apprentice Sandbox..."
              : "Verify Counterexample & Upgrade Mastery"}
          </span>
        </button>
      </form>

      {error && (
        <div className="mt-3.5 rounded-lg border border-fault-line bg-fault-tint px-3.5 py-2.5 text-[13px] text-fault-ink">
          <span className="font-semibold">Verification Error: </span>
          {error}
        </div>
      )}

      {result && (
        <div
          className={`mt-3.5 rounded-lg border p-3.5 text-[13px] ${
            result.passed
              ? "border-verified-line bg-verified-tint text-ink"
              : "border-pending-line bg-pending-tint text-ink"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
            <span>
              {tb.apprenticeName}: &ldquo;{result.apprenticeReply}&rdquo;
            </span>
            <span className="font-mono text-xs">Score {result.score}/100</span>
          </div>
          <p className="mt-2 font-mono text-xs text-ink-secondary">
            {result.counterexampleFeedback}
          </p>
          {result.explanationFeedback && (
            <p className="mt-1.5 text-xs text-ink-muted">
              {result.explanationFeedback}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5">
              {result.diagnosisCorrect ? (
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-verified" />
              ) : (
                <XCircle aria-hidden="true" className="h-3.5 w-3.5 text-fault" />
              )}
              Root Cause Diagnosis
            </span>
            <span className="inline-flex items-center gap-1.5">
              {result.counterexampleVerified ? (
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-verified" />
              ) : (
                <XCircle aria-hidden="true" className="h-3.5 w-3.5 text-fault" />
              )}
              {scenario.mode === "code"
                ? "Sandbox Counterexample (Deterministic)"
                : "Math Counterexample (Deterministic)"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              {result.explanationRubricMatched ? (
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-verified" />
              ) : (
                <XCircle aria-hidden="true" className="h-3.5 w-3.5 text-fault" />
              )}
              Principle Rubric (Heuristic)
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
