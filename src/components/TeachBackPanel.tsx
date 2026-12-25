"use client";

import React, { useMemo, useState } from "react";
import { Award, CheckCircle2, GraduationCap, Play, XCircle } from "lucide-react";
import type {
  LlmConfig,
  MisconceptionSpec,
  ScenarioSpec,
  TeachBackResponse,
} from "@/lib/engine/types";

interface Props {
  scenario: ScenarioSpec;
  misconception: MisconceptionSpec;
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

  const allOptions = useMemo(() => {
    const merged = [...tb.correctOptions, ...tb.distractorOptions];
    // 确定性稳定打乱顺序，避免每次重新渲染选项跳动
    return merged.sort((a, b) => a.length - b.length);
  }, [tb.correctOptions, tb.distractorOptions]);

  const [selectedOption, setSelectedOption] = useState<string>("");
  const [counterexampleInput, setCounterexampleInput] = useState<string>(
    tb.sampleCounterexampleInput
  );
  const [explanation, setExplanation] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeachBackResponse | null>(null);

  // 切换误区时重置表单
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
    <div
      className={`rounded-2xl border p-4 transition-all ${
        result?.passed
          ? "border-emerald-500/60 bg-emerald-950/25"
          : unlocked
            ? "border-amber-400/55 bg-[#151824] shadow-lg shadow-amber-500/5"
            : "border-slate-800/90 bg-[#101522]/85"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GraduationCap
            className={`h-4 w-4 ${
              result?.passed
                ? "text-emerald-400"
                : unlocked
                  ? "text-amber-300"
                  : "text-slate-400"
            }`}
          />
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Stage 3 · Teach-Back Transfer Verification
            </h3>
            <p className="text-xs text-slate-400">
              Catch {tb.apprenticeName}&apos;s hidden bug &amp; break it in the sandbox to upgrade{" "}
              <span className="text-amber-300">Fragile</span> →{" "}
              <span className="text-emerald-300">Verified Mastery</span>.
            </p>
          </div>
        </div>
        {result?.passed ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200">
            <Award className="h-3.5 w-3.5" />
            Verified Mastery Earned
          </span>
        ) : unlocked ? (
          <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
            Ready to Verify
          </span>
        ) : (
          <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] text-slate-400">
            Practice Available (Best after fixing Stage 1-2)
          </span>
        )}
      </div>

      {/* AI 学徒的错误宣称与代码 */}
      <div className="mt-3 rounded-xl border border-slate-800 bg-[#0b101d] p-3">
        <p className="text-xs font-semibold text-indigo-300">{tb.apprenticeName} says:</p>
        <p className="mt-1 text-xs italic text-slate-200">&ldquo;{tb.apprenticeClaim}&rdquo;</p>
        {tb.apprenticeCode && (
          <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-[#070b14] p-2.5 text-[11px] leading-relaxed text-slate-300">
            {tb.apprenticeCode}
          </pre>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 space-y-3">
        <div>
          <label className="block text-xs font-medium text-slate-300">
            1. Pinpoint {tb.apprenticeName}&apos;s exact misconception:
          </label>
          <div className="mt-1.5 space-y-1.5">
            {allOptions.map((opt) => (
              <label
                key={opt}
                className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs transition ${
                  selectedOption === opt
                    ? "border-sky-400/70 bg-sky-500/15 text-slate-100"
                    : "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name={`tb-opt-${misconception.id}`}
                  checked={selectedOption === opt}
                  onChange={() => setSelectedOption(opt)}
                  className="mt-0.5 accent-sky-400"
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            2. Enter a minimal counterexample to break {tb.apprenticeName} in the sandbox:
          </label>
          <input
            type="text"
            value={counterexampleInput}
            onChange={(e) => setCounterexampleInput(e.target.value)}
            placeholder={tb.sampleCounterexampleInput}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            {scenario.mode === "code"
              ? `Pass JSON argument array for ${tb.functionName ?? scenario.functionName}, e.g. ${tb.sampleCounterexampleInput}`
              : `Provide concrete cohort numbers or subgroup contrast, e.g. ${tb.sampleCounterexampleInput}`}
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="block text-xs font-medium text-slate-300">
              3. Explain the underlying principle in 1–2 sentences:
            </label>
            <button
              type="button"
              onClick={() => {
                setSelectedOption(tb.correctOptions[0]);
                setCounterexampleInput(tb.sampleCounterexampleInput);
                setExplanation(tb.idealExplanation);
              }}
              className="text-[11px] text-sky-400 hover:text-sky-300"
            >
              Fill sample solution (demo)
            </button>
          </div>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Explain WHY this counterexample disproves the apprentice's mental model..."
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !selectedOption || !counterexampleInput.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play className="h-3.5 w-3.5" />
          {loading
            ? "Verifying Against Apprentice Sandbox..."
            : "Verify Counterexample & Upgrade Mastery"}
        </button>
      </form>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/45 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
          <span className="font-semibold">Verification Error: </span>
          {error}
        </div>
      )}

      {result && (
        <div
          className={`mt-3 rounded-xl border p-3 text-xs ${
            result.passed
              ? "border-emerald-500/45 bg-emerald-950/40 text-emerald-100"
              : "border-amber-500/45 bg-amber-950/30 text-amber-100"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
            <span>
              {tb.apprenticeName}: &ldquo;{result.apprenticeReply}&rdquo;
            </span>
            <span className="font-mono">Score {result.score}/100</span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] opacity-90">
            {result.counterexampleFeedback}
          </p>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1">
              {result.diagnosisCorrect ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-rose-400" />
              )}
              Root Cause Diagnosis
            </span>
            <span className="inline-flex items-center gap-1">
              {result.counterexampleVerified ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-rose-400" />
              )}
              Sandbox Counterexample Verified
            </span>
            <span className="inline-flex items-center gap-1">
              {result.explanationSufficient ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-rose-400" />
              )}
              Principle Transfer
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
