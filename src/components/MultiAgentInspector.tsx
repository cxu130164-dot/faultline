"use client";

import React, { useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AgentTraceStep, GuardrailCheckResult } from "@/lib/engine/types";

interface Props {
  socraticMessage: string;
  guardrail: GuardrailCheckResult;
  agentTrace: AgentTraceStep[];
  scaffoldLevel: 1 | 2 | 3;
  onChangeScaffold: (level: 1 | 2 | 3) => void;
  totalDurationMs: number;
}

const STATUS_BADGE: Record<AgentTraceStep["status"], string> = {
  completed: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  verified: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  retried: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  intercepted: "border-rose-500/50 bg-rose-500/20 text-rose-300",
};

export function MultiAgentInspector({
  socraticMessage,
  guardrail,
  agentTrace,
  scaffoldLevel,
  onChangeScaffold,
  totalDurationMs,
}: Props) {
  const [traceExpanded, setTraceExpanded] = useState(true);

  return (
    <div className="space-y-3">
      {/* Socratic Coach + Anti-Leakage Guardrail 卡片 */}
      <div className="rounded-2xl border border-sky-500/35 bg-[#101829] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Socratic Coach (Zero-Spoiler Guardrailed)
            </h3>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
            {([1, 2, 3] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChangeScaffold(lvl)}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  scaffoldLevel === lvl
                    ? "bg-sky-500/25 text-sky-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                L{lvl}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-2.5 text-sm leading-relaxed text-slate-100">
          {socraticMessage}
        </p>

        {/* 防泄题护栏拦截实况展示 */}
        {guardrail.leakageDetected ? (
          <div className="mt-3 rounded-xl border border-rose-500/45 bg-rose-950/30 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
              <ShieldAlert className="h-4 w-4" />
              Anti-Leakage Guardrail Intercepted Spoiler Draft (Score{" "}
              {guardrail.leakageScore})
            </div>
            <ul className="mt-1 list-disc pl-4 text-[11px] text-rose-200/90">
              {guardrail.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            {guardrail.originalDraft && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                  Inspect blocked spoiler draft
                </summary>
                <pre className="mt-1.5 max-h-32 overflow-auto rounded-lg bg-slate-950/90 p-2 text-[11px] text-rose-300/80 line-through">
                  {guardrail.originalDraft}
                </pre>
              </details>
            )}
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Guardrail audit passed (leakage score {guardrail.leakageScore} &lt; 0.34 threshold) — zero answer leakage.
          </div>
        )}
      </div>

      {/* Live 4-Agent Multi-Agent Orchestration Inspector */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-4">
        <button
          type="button"
          onClick={() => setTraceExpanded((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Live Multi-Agent Orchestration Inspector
              </h3>
              <p className="text-[11px] text-slate-400">
                4 specialized agents coordinated with deterministic sandbox &amp; guardrail verifiers ·{" "}
                <span className="font-mono text-sky-300">{totalDurationMs}ms</span>
              </p>
            </div>
          </div>
          {traceExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {traceExpanded && (
          <div className="mt-3 space-y-2.5">
            {agentTrace.map((step) => (
              <div
                key={`${step.stepIndex}-${step.agentId}`}
                className="rounded-xl border border-slate-800 bg-[#0b101d] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-indigo-500/20 font-mono text-[11px] font-bold text-indigo-300">
                      {step.stepIndex}
                    </span>
                    <Bot className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-xs font-semibold text-slate-100">
                      {step.agentName}
                    </span>
                    <span className="hidden text-[11px] text-slate-400 sm:inline">
                      · {step.role}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-slate-400">
                      {step.durationMs}ms
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${STATUS_BADGE[step.status]}`}
                    >
                      {step.status}
                    </span>
                  </div>
                </div>

                <p className="mt-1.5 text-xs text-slate-300">{step.outputSummary}</p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {step.toolsUsed.map((tool) => (
                    <span
                      key={tool}
                      className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-sky-300"
                    >
                      {tool}
                    </span>
                  ))}
                  {step.verifierNote && (
                    <span className="ml-auto font-mono text-[10px] text-amber-300">
                      [{step.verifierNote}]
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
