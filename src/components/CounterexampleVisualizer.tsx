"use client";

import React from "react";
import { CheckCircle2, Flame, ShieldCheck, XCircle } from "lucide-react";
import type { VerifiedCounterexample } from "@/lib/engine/types";

interface Props {
  counterexample: VerifiedCounterexample | null;
  allVerifiedPass: boolean;
}

export function CounterexampleVisualizer({
  counterexample,
  allVerifiedPass,
}: Props) {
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
      </div>
    </div>
  );
}
