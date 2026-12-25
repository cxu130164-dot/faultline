"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import type { VerifiedCounterexample } from "@/lib/engine/types";

interface Props {
  counterexample: VerifiedCounterexample | null;
  allVerifiedPass: boolean;
}

export function CounterexampleVisualizer({
  counterexample,
  allVerifiedPass,
}: Props) {
  const traceFrames = counterexample?.visualBreakdown.traceFrames ?? [];
  const firstDivergeIndex = Math.max(
    0,
    traceFrames.findIndex((f) => f.diverged)
  );
  const [stepIdx, setStepIdx] = useState<number>(firstDivergeIndex);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
      if (e.matches) setIsPlaying(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    setIsPlaying(false);
    const nextFrames = counterexample?.visualBreakdown.traceFrames ?? [];
    const idx = nextFrames.findIndex((f) => f.diverged);
    setStepIdx(idx >= 0 ? idx : 0);
  }, [counterexample?.id, counterexample?.visualBreakdown.title]);

  useEffect(() => {
    if (!isPlaying || prefersReducedMotion || traceFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= traceFrames.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900);
    return () => window.clearInterval(timer);
  }, [isPlaying, prefersReducedMotion, traceFrames.length]);

  if (allVerifiedPass || !counterexample) {
    return (
      <section className="rounded-2xl border border-verified-line bg-verified-tint p-5">
        <div className="flex items-center gap-2 text-verified-ink">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
          <h2 className="text-base font-semibold">
            Zero Divergent Counterexamples Found
          </h2>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
          Your solution survived every adversarial boundary case in the deterministic verifier.
          In FaultLine, passing tests earns <strong className="text-ink">Fragile Mastery</strong> — complete{" "}
          <strong className="text-ink">Stage 3 (Teach-Back)</strong> in the workspace to prove durable transfer and unlock{" "}
          <strong className="text-verified-ink">Verified Mastery</strong>.
        </p>
      </section>
    );
  }

  const { visualBreakdown } = counterexample;
  const payload = visualBreakdown.payload;
  const safeStepIdx = Math.min(stepIdx, Math.max(0, traceFrames.length - 1));
  const activeFrame = traceFrames[safeStepIdx];
  const isMathVerified = counterexample.verificationMethod === "deterministic-math";

  return (
    <section className="rounded-2xl border border-fault-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-fault-line bg-fault-tint text-fault-ink">
            <Flame aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-ink">
              {isMathVerified
                ? "Math-Verified Minimal Counterexample"
                : "Sandbox-Verified Minimal Counterexample"}
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">{counterexample.label}</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-verified-line bg-verified-tint px-2.5 py-1 text-xs font-medium text-verified-ink">
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isMathVerified
              ? `Math Verified in ${counterexample.durationMs}ms`
              : `Verified in ${counterexample.durationMs}ms (Rejected ${counterexample.candidatesRejected}/${counterexample.candidatesEvaluated})`}
          </span>
        </div>
      </div>

      {/* 认知冲突直击提示 */}
      <div className="mt-3 rounded-lg border border-pending-line bg-pending-tint px-3.5 py-2.5 text-[13px] font-medium text-pending-ink">
        {counterexample.cognitiveConflictPrompt}
      </div>

      {/* 学生输出 vs 权威真值对照 */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-fault-line bg-fault-tint p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-fault-ink">
            <XCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            Your Model Produced
          </div>
          <div className="mt-1 break-words font-mono text-sm font-semibold text-ink">
            {counterexample.studentError
              ? counterexample.studentError
              : JSON.stringify(counterexample.studentOutput)}
          </div>
        </div>
        <div className="rounded-lg border border-verified-line bg-verified-tint p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-verified-ink">
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            Deterministic Reality
          </div>
          <div className="mt-1 break-words font-mono text-sm font-semibold text-ink">
            {JSON.stringify(counterexample.expectedOutput)}
          </div>
        </div>
      </div>

      {/* 按场景类型定制可视化分解 */}
      <div className="mt-3 rounded-lg border border-line bg-inset p-3.5">
        <p className="mb-2.5 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">
          {visualBreakdown.title}
        </p>

        {visualBreakdown.kind === "coin-stack" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="text-[13px] font-medium text-fault-ink">
                Greedy Path (
                {(payload.greedyPicks as number[]).length} coins
                {(payload.greedyRemainder as number) > 0
                  ? `, stuck remainder=${String(payload.greedyRemainder)}`
                  : ""}
                )
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(payload.greedyPicks as number[]).map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-fault-line bg-fault-tint font-mono text-xs font-bold text-fault-ink"
                  >
                    {c}
                  </span>
                ))}
                {(payload.greedyRemainder as number) > 0 && (
                  <span className="inline-flex items-center rounded-full border border-fault-line bg-fault-tint px-2.5 text-xs text-fault-ink">
                    left {String(payload.greedyRemainder)}!
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-verified-ink">
                Optimal Path ({(payload.optimalPicks as number[]).length} coins)
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(payload.optimalPicks as number[]).map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-verified-line bg-verified-tint font-mono text-xs font-bold text-verified-ink"
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "binary-trace" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {(payload.nums as number[]).map((num, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col items-center rounded-lg border px-2.5 py-1.5 font-mono text-xs ${
                    num === payload.target
                      ? "border-verified-line bg-verified-tint text-verified-ink"
                      : "border-line-strong bg-surface text-ink-secondary"
                  }`}
                >
                  <span className="text-xs text-ink-muted">idx {idx}</span>
                  <span className="font-bold text-ink">{num}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              {(
                payload.traceSteps as {
                  left: number;
                  right: number;
                  mid: number;
                  note: string;
                }[]
              ).map((st, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-line bg-code px-3 py-1.5 font-mono text-xs text-ink-secondary"
                >
                  Step {idx + 1}: L={st.left}, R={st.right}, M={st.mid} —{" "}
                  <span className="text-pending-ink">{st.note}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "memory-alias" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[13px] font-medium text-fault-ink">
                Your Grid (All rows → Same Heap Ptr #0x1A)
              </p>
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-fault-line bg-code p-2.5 text-xs text-fault-ink">
                {JSON.stringify(payload.studentGrid, null, 2)}
              </pre>
            </div>
            <div>
              <p className="text-[13px] font-medium text-verified-ink">
                Expected Grid (Distinct Row Allocations)
              </p>
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-verified-line bg-code p-2.5 text-xs text-verified-ink">
                {JSON.stringify(payload.expectedGrid, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "recursion-stack" && (
          <div className="space-y-1.5 font-mono text-[13px] text-ink-secondary">
            <div>
              Input:{" "}
              <span className="text-brand-ink">
                fastPow({String(payload.x)}, {String(payload.n)})
              </span>
            </div>
            <div>
              Next recursive exponent `Math.floor({String(payload.n)} / 2)` ={" "}
              <span className="font-bold text-fault-ink">{String(payload.floorHalf)}</span>
              {Boolean(payload.isNegativeLoop)
                ? " ← Fixed point! Repeats forever until stack overflow"
                : " ← Remainder +1 exponent dropped"}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "base-rate-grid" && (
          <div className="space-y-3 text-[13px]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-verified-line bg-verified-tint p-2.5">
                <div className="text-xs text-verified-ink">True Positives (Actually Sick)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-ink">
                  {String(payload.truePos)} / 10,000
                </div>
              </div>
              <div className="rounded-lg border border-fault-line bg-fault-tint p-2.5">
                <div className="text-xs text-fault-ink">False Positives (Healthy)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-ink">
                  {String(payload.falsePos)} / 10,000
                </div>
              </div>
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap justify-between gap-1 text-xs text-ink-muted">
                <span>Composition of Positive Test Pool (~110 people)</span>
                <span className="font-mono text-pending-ink">
                  Only {String(payload.posteriorPct)}% actually sick
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-code">
                <div
                  className="bg-verified"
                  style={{ width: `${Number(payload.posteriorPct)}%` }}
                  title="True Positives"
                />
                <div
                  className="bg-fault"
                  style={{ width: `${100 - Number(payload.posteriorPct)}%` }}
                  title="False Positives"
                />
              </div>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "simpson-bars" && (
          <div className="space-y-2.5 text-[13px]">
            {[
              {
                label: `Mild Subgroup (A n=${String(payload.aMildN)}, B n=${String(payload.bMildN)})`,
                a: Number(payload.aMild),
                b: Number(payload.bMild),
              },
              {
                label: `Severe Subgroup (A n=${String(payload.aSevereN)}, B n=${String(payload.bSevereN)})`,
                a: Number(payload.aSevere),
                b: Number(payload.bSevere),
              },
              {
                label: "Pooled Aggregate (Confounded)",
                a: Number(payload.aPooled),
                b: Number(payload.bPooled),
              },
            ].map((row, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex flex-wrap justify-between gap-1 text-xs text-ink-secondary">
                  <span>{row.label}</span>
                  <span className="font-mono">
                    A: {row.a}% | <strong className="text-verified-ink">B: {row.b}%</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="h-2 overflow-hidden rounded-full bg-code">
                    <div className="h-full bg-ink-muted" style={{ width: `${row.a}%` }} />
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-code">
                    <div className="h-full bg-verified" style={{ width: `${row.b}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {visualBreakdown.kind === "float-precision" && (
          <div className="space-y-2.5 text-[13px]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-fault-line bg-fault-tint p-2.5">
                <div className="text-xs text-fault-ink">IEEE-754 Binary64 Sum</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-ink">
                  {String(payload.actualFloatSum)}
                </div>
              </div>
              <div className="rounded-lg border border-verified-line bg-verified-tint p-2.5">
                <div className="text-xs text-verified-ink">Exact Base-10 Target</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-ink">
                  {String(payload.budget)}{" "}
                  <span className="text-xs font-normal text-pending-ink">
                    (drift {Number(payload.drift).toExponential(2)})
                  </span>
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              {(
                (payload.stepRows as {
                  index: number;
                  item: number;
                  floatSum: number;
                  exactDecimal: number;
                  drift: number;
                }[]) ?? []
              ).map((r) => (
                <div
                  key={r.index}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-code px-3 py-1.5 font-mono text-xs text-ink-secondary"
                >
                  <span>
                    +{r.item} → binary64:{" "}
                    <strong className={r.drift !== 0 ? "text-fault-ink" : "text-ink"}>
                      {String(r.floatSum)}
                    </strong>
                  </span>
                  <span className="text-ink-muted">
                    exact: {r.exactDecimal.toFixed(2)} (Δ={r.drift})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "closure-scope" && (
          <div className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
            <div className="rounded-lg border border-fault-line bg-fault-tint p-3">
              <div className="text-xs font-semibold text-fault-ink">
                Single Shared `var` Slot (Hoisted)
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-xs">
                {((payload.values as number[]) ?? []).map((_, idx) => (
                  <span
                    key={idx}
                    className="rounded-lg border border-fault-line bg-code px-2 py-0.5 text-fault-ink"
                  >
                    cb[{idx}] → slot#0
                  </span>
                ))}
              </div>
              <div className="mt-2 font-mono text-xs text-ink">
                Post-loop return: <strong>{JSON.stringify(payload.studentOutput)}</strong>
              </div>
            </div>
            <div className="rounded-lg border border-verified-line bg-verified-tint p-3">
              <div className="text-xs font-semibold text-verified-ink">
                Per-Iteration `let`/`const` Frames
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-xs">
                {((payload.values as number[]) ?? []).map((v, idx) => (
                  <span
                    key={idx}
                    className="rounded-lg border border-verified-line bg-code px-2 py-0.5 text-verified-ink"
                  >
                    cb[{idx}] → frame#{idx}({v})
                  </span>
                ))}
              </div>
              <div className="mt-2 font-mono text-xs text-ink">
                Post-loop return: <strong>{JSON.stringify(payload.expectedOutput)}</strong>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 交互式步进执行轨迹调试器 */}
      {traceFrames.length > 0 && activeFrame && (
        <div className="mt-3 rounded-lg border border-line bg-inset p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Zap aria-hidden="true" className="h-3.5 w-3.5 text-pending" />
              <span className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Step-by-Step Counterexample Trace ({safeStepIdx + 1}/{traceFrames.length})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous trace step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.max(0, i - 1));
                }}
                disabled={safeStepIdx === 0}
                className="rounded-lg border border-line-strong bg-surface p-1.5 text-ink-secondary transition-colors hover:border-brand hover:text-ink disabled:opacity-40"
              >
                <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={prefersReducedMotion}
                title={
                  prefersReducedMotion
                    ? "Auto-replay disabled because prefers-reduced-motion is active"
                    : "Replay trace steps"
                }
                onClick={() => {
                  if (!isPlaying && safeStepIdx >= traceFrames.length - 1) {
                    setStepIdx(0);
                  }
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-line bg-brand-tint px-2.5 py-1 text-xs font-medium text-brand-ink transition-colors hover:border-brand disabled:opacity-40"
              >
                {isPlaying ? (
                  <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <Play aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                <span>{isPlaying ? "Pause" : "Replay"}</span>
              </button>
              <button
                type="button"
                aria-label="Next trace step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.min(traceFrames.length - 1, i + 1));
                }}
                disabled={safeStepIdx >= traceFrames.length - 1}
                className="rounded-lg border border-line-strong bg-surface p-1.5 text-ink-secondary transition-colors hover:border-brand hover:text-ink disabled:opacity-40"
              >
                <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Jump to first divergence point"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(firstDivergeIndex);
                }}
                className="rounded-lg border border-fault-line bg-fault-tint px-2.5 py-1 text-xs font-semibold text-fault-ink transition-colors hover:border-fault"
              >
                Divergence
              </button>
              <button
                type="button"
                aria-label="Reset trace to step 1"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(0);
                }}
                className="rounded-lg border border-line-strong bg-surface p-1.5 text-ink-muted transition-colors hover:border-brand hover:text-ink"
              >
                <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {traceFrames.map((f, idx) => (
              <button
                key={f.step}
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(idx);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  idx === safeStepIdx
                    ? f.diverged
                      ? "border-fault bg-fault-tint text-fault-ink"
                      : "border-brand bg-brand-tint text-brand-ink"
                    : f.diverged
                      ? "border-fault-line bg-surface text-fault-ink hover:border-fault"
                      : "border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                S{f.step}: {f.label}
                {f.diverged ? " !" : ""}
              </button>
            ))}
          </div>

          <div className="mt-2.5 rounded-lg border border-line bg-code p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                Step {activeFrame.step}: {activeFrame.label}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  activeFrame.diverged
                    ? "border-fault-line bg-fault-tint text-fault-ink"
                    : "border-line-strong bg-surface text-ink-secondary"
                }`}
              >
                {activeFrame.diverged ? "Mental Model Diverged" : "Aligned So Far"}
              </span>
            </div>
            <p className="mt-1.5 font-mono text-xs text-ink-muted">
              {activeFrame.stateSummary}
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-fault-line bg-fault-tint px-3 py-2 text-xs">
                <span className="font-mono text-xs uppercase tracking-wide text-fault-ink">
                  Your Model State
                </span>
                <div className="mt-1 break-words font-mono text-ink">
                  {activeFrame.studentValue}
                </div>
              </div>
              <div className="rounded-lg border border-verified-line bg-verified-tint px-3 py-2 text-xs">
                <span className="font-mono text-xs uppercase tracking-wide text-verified-ink">
                  Deterministic Reality
                </span>
                <div className="mt-1 break-words font-mono text-ink">
                  {activeFrame.expectedValue}
                </div>
              </div>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-pending-ink">
              {activeFrame.note}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
