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

  // 反例切换时自动定位到首次分叉帧并暂停播放
  useEffect(() => {
    setIsPlaying(false);
    const nextFrames = counterexample?.visualBreakdown.traceFrames ?? [];
    const idx = nextFrames.findIndex((f) => f.diverged);
    setStepIdx(idx >= 0 ? idx : 0);
  }, [counterexample?.id, counterexample?.visualBreakdown.title]);

  // 自动步进回放定时器
  useEffect(() => {
    if (!isPlaying || traceFrames.length <= 1) return;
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
  }, [isPlaying, traceFrames.length]);

  if (allVerifiedPass || !counterexample) {
    return (
      <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-4">
        <div className="flex items-center gap-2 text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          <h3 className="text-sm font-semibold">
            Zero Divergent Counterexamples Found
          </h3>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-emerald-100/80">
          Your solution survived every adversarial boundary case in the deterministic sandbox.
          In FaultLine, passing tests earns <strong>Fragile Mastery</strong> — complete{" "}
          <strong>Stage 3 (Teach-Back)</strong> in the workspace to prove durable transfer and unlock{" "}
          <strong>Verified Mastery</strong>.
        </p>
      </div>
    );
  }

  const { visualBreakdown } = counterexample;
  const payload = visualBreakdown.payload;
  const safeStepIdx = Math.min(stepIdx, Math.max(0, traceFrames.length - 1));
  const activeFrame = traceFrames[safeStepIdx];

  return (
    <div className="rounded-2xl border border-rose-500/45 bg-[#14101d] p-4 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400">
            <Flame className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-rose-200">
              Sandbox-Verified Minimal Counterexample
            </h3>
            <p className="text-xs text-slate-400">{counterexample.label}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Verified in {counterexample.durationMs}ms (Rejected{" "}
          {counterexample.candidatesRejected}/{counterexample.candidatesEvaluated})
        </div>
      </div>

      {/* 认知冲突直击提示 */}
      <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-100">
        {counterexample.cognitiveConflictPrompt}
      </div>

      {/* 学生输出 vs 权威真值对照 */}
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-300">
            <XCircle className="h-3.5 w-3.5" />
            Your Model Produced
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-rose-100">
            {counterexample.studentError
              ? counterexample.studentError
              : JSON.stringify(counterexample.studentOutput)}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Deterministic Reality
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-emerald-100">
            {JSON.stringify(counterexample.expectedOutput)}
          </div>
        </div>
      </div>

      {/* 按场景类型定制可视化分解 */}
      <div className="mt-3 rounded-xl border border-slate-800 bg-[#0b101d] p-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {visualBreakdown.title}
        </p>

        {visualBreakdown.kind === "coin-stack" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="text-xs text-rose-300">
                Greedy Path (
                {(payload.greedyPicks as number[]).length} coins
                {(payload.greedyRemainder as number) > 0
                  ? `, stuck remainder=${String(payload.greedyRemainder)}`
                  : ""}
                )
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(payload.greedyPicks as number[]).map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-400/50 bg-rose-500/20 font-mono text-xs font-bold text-rose-200"
                  >
                    {c}
                  </span>
                ))}
                {(payload.greedyRemainder as number) > 0 && (
                  <span className="inline-flex items-center rounded-full border border-rose-500/60 bg-rose-950 px-2 text-[11px] text-rose-300">
                    left {String(payload.greedyRemainder)}!
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-xs text-emerald-300">
                Optimal Path ({(payload.optimalPicks as number[]).length} coins)
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(payload.optimalPicks as number[]).map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/20 font-mono text-xs font-bold text-emerald-200"
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "binary-trace" && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {(payload.nums as number[]).map((num, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col items-center rounded-lg border px-2.5 py-1 font-mono text-xs ${
                    num === payload.target
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border-slate-700 bg-slate-900 text-slate-300"
                  }`}
                >
                  <span className="text-[10px] text-slate-400">idx {idx}</span>
                  <span className="font-bold">{num}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1">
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
                  className="rounded-lg bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-300"
                >
                  Step {idx + 1}: L={st.left}, R={st.right}, M={st.mid} —{" "}
                  <span className="text-amber-300">{st.note}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "memory-alias" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-rose-300">
                Your Grid (All rows → Same Heap Ptr #0x1A)
              </p>
              <pre className="mt-1.5 rounded-lg border border-rose-500/30 bg-rose-950/30 p-2 text-xs text-rose-200">
                {JSON.stringify(payload.studentGrid, null, 2)}
              </pre>
            </div>
            <div>
              <p className="text-xs text-emerald-300">
                Expected Grid (Distinct Row Allocations)
              </p>
              <pre className="mt-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2 text-xs text-emerald-200">
                {JSON.stringify(payload.expectedGrid, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "recursion-stack" && (
          <div className="space-y-1.5 font-mono text-xs text-slate-300">
            <div>
              Input: <span className="text-sky-300">fastPow({String(payload.x)}, {String(payload.n)})</span>
            </div>
            <div>
              Next recursive exponent `Math.floor({String(payload.n)} / 2)` ={" "}
              <span className="font-bold text-rose-300">{String(payload.floorHalf)}</span>
              {Boolean(payload.isNegativeLoop)
                ? "  ← Fixed point! Repeats forever until stack overflow"
                : "  ← Remainder +1 exponent dropped"}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "base-rate-grid" && (
          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 p-2">
                <div className="text-[11px] text-emerald-300">True Positives (Actually Sick)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-emerald-200">
                  {String(payload.truePos)} / 10,000
                </div>
              </div>
              <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-2">
                <div className="text-[11px] text-rose-300">False Positives (Healthy!)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-rose-200">
                  {String(payload.falsePos)} / 10,000
                </div>
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                <span>Composition of Positive Test Pool (~110 people)</span>
                <span className="font-mono text-amber-300">
                  Only {String(payload.posteriorPct)}% actually sick
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="bg-emerald-400"
                  style={{ width: `${Number(payload.posteriorPct)}%` }}
                  title="True Positives"
                />
                <div
                  className="bg-rose-500/80"
                  style={{ width: `${100 - Number(payload.posteriorPct)}%` }}
                  title="False Positives"
                />
              </div>
            </div>
          </div>
        )}

        {visualBreakdown.kind === "simpson-bars" && (
          <div className="space-y-2 text-xs">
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
                label: "Pooled Aggregate (Confounded!)",
                a: Number(payload.aPooled),
                b: Number(payload.bPooled),
              },
            ].map((row, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>{row.label}</span>
                  <span className="font-mono">
                    A: {row.a}% | <strong className="text-emerald-300">B: {row.b}%</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full bg-sky-400" style={{ width: `${row.a}%` }} />
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full bg-emerald-400" style={{ width: `${row.b}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {visualBreakdown.kind === "float-precision" && (
          <div className="space-y-2 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-2">
                <div className="text-[11px] text-rose-300">IEEE-754 Binary64 Sum</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-rose-100">
                  {String(payload.actualFloatSum)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 p-2">
                <div className="text-[11px] text-emerald-300">Exact Base-10 Target</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-100">
                  {String(payload.budget)}{" "}
                  <span className="text-[11px] font-normal text-amber-300">
                    (drift {Number(payload.drift).toExponential(2)})
                  </span>
                </div>
              </div>
            </div>
            <div className="space-y-1">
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-300"
                >
                  <span>
                    +{r.item} → binary64:{" "}
                    <strong className={r.drift !== 0 ? "text-rose-300" : "text-slate-100"}>
                      {String(r.floatSum)}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    exact: {r.exactDecimal.toFixed(2)} (Δ={r.drift})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {visualBreakdown.kind === "closure-scope" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-2.5">
              <div className="text-[11px] font-semibold text-rose-300">
                Single Shared `var` Slot (Hoisted)
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                {((payload.values as number[]) ?? []).map((_, idx) => (
                  <span
                    key={idx}
                    className="rounded border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-rose-200"
                  >
                    cb[{idx}] → slot#0
                  </span>
                ))}
              </div>
              <div className="mt-2 font-mono text-[11px] text-rose-200">
                Post-loop return: <strong>{JSON.stringify(payload.studentOutput)}</strong>
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/25 p-2.5">
              <div className="text-[11px] font-semibold text-emerald-300">
                Per-Iteration `let`/`const` Frames
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                {((payload.values as number[]) ?? []).map((v, idx) => (
                  <span
                    key={idx}
                    className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-200"
                  >
                    cb[{idx}] → frame#{idx}({v})
                  </span>
                ))}
              </div>
              <div className="mt-2 font-mono text-[11px] text-emerald-200">
                Post-loop return: <strong>{JSON.stringify(payload.expectedOutput)}</strong>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 交互式步进执行轨迹调试器（支持单步/播放/直达分叉点） */}
      {traceFrames.length > 0 && activeFrame && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#0b101d] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Step-by-Step Counterexample Trace ({safeStepIdx + 1}/{traceFrames.length})
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous trace step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.max(0, i - 1));
                }}
                disabled={safeStepIdx === 0}
                className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-sky-400 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isPlaying && safeStepIdx >= traceFrames.length - 1) {
                    setStepIdx(0);
                  }
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25"
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {isPlaying ? "Pause" : "Replay"}
              </button>
              <button
                type="button"
                aria-label="Next trace step"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx((i) => Math.min(traceFrames.length - 1, i + 1));
                }}
                disabled={safeStepIdx >= traceFrames.length - 1}
                className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-sky-400 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Jump to first divergence point"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(firstDivergeIndex);
                }}
                className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25"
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
                className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-400 hover:text-slate-200"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* 步进时间轴胶囊 */}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {traceFrames.map((f, idx) => (
              <button
                key={f.step}
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setStepIdx(idx);
                }}
                className={`rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                  idx === safeStepIdx
                    ? f.diverged
                      ? "border-rose-400 bg-rose-500/25 text-rose-100"
                      : "border-sky-400 bg-sky-500/25 text-sky-100"
                    : f.diverged
                      ? "border-rose-500/35 bg-rose-950/30 text-rose-300/90 hover:border-rose-400"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700"
                }`}
              >
                S{f.step}: {f.label}
                {f.diverged ? " !" : ""}
              </button>
            ))}
          </div>

          {/* 当前帧详细状态对比 */}
          <div className="mt-2.5 rounded-lg border border-slate-800/90 bg-slate-950/70 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-200">
                Step {activeFrame.step}: {activeFrame.label}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  activeFrame.diverged
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {activeFrame.diverged ? "Mental Model Diverged" : "Aligned So Far"}
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-slate-400">
              {activeFrame.stateSummary}
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-rose-500/25 bg-rose-950/20 px-2.5 py-1.5 text-[11px]">
                <span className="text-[10px] uppercase tracking-wider text-rose-300">
                  Your Model State
                </span>
                <div className="mt-0.5 font-mono text-rose-100">
                  {activeFrame.studentValue}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-1.5 text-[11px]">
                <span className="text-[10px] uppercase tracking-wider text-emerald-300">
                  Deterministic Reality
                </span>
                <div className="mt-0.5 font-mono text-emerald-100">
                  {activeFrame.expectedValue}
                </div>
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-amber-200/90">
              {activeFrame.note}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
