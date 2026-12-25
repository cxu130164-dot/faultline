"use client";

import React, { useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AgentTraceStep, GuardrailCheckResult } from "@/lib/engine/types";

export interface SocraticDialogueTurn {
  id: string;
  learnerQuestion: string;
  coachReply: string;
  guardrailIntercepted: boolean;
  refusalPolicyApplied: boolean;
  scaffoldLevel: 1 | 2 | 3;
}

interface Props {
  socraticMessage: string;
  guardrail: GuardrailCheckResult;
  agentTrace: AgentTraceStep[];
  scaffoldLevel: 1 | 2 | 3;
  onChangeScaffold: (level: 1 | 2 | 3) => void;
  totalDurationMs: number;
  dialogueTurns: SocraticDialogueTurn[];
  askingFollowUp: boolean;
  followUpError?: string | null;
  onAskFollowUp: (question: string) => void;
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
  dialogueTurns,
  askingFollowUp,
  followUpError,
  onAskFollowUp,
}: Props) {
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [followUpInput, setFollowUpInput] = useState("");

  const quickQuestions = [
    "Why does my model fail here?",
    "Just give me the fixed code!",
    "What invariant should I check?",
  ];

  function submitFollowUp(q?: string) {
    const text = (q ?? followUpInput).trim();
    if (!text || askingFollowUp) return;
    onAskFollowUp(text);
    setFollowUpInput("");
  }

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

        {/* 多轮苏格拉底追问交互区（全程受防泄题护栏保护） */}
        <div className="mt-3.5 border-t border-slate-800/80 pt-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
            Ask Socratic Coach (Guardrailed Follow-Up)
          </div>

          {dialogueTurns.length > 0 && (
            <div className="mt-2 max-h-44 space-y-2 overflow-y-auto pr-1">
              {dialogueTurns.map((turn) => (
                <div
                  key={turn.id}
                  className="space-y-1.5 rounded-xl border border-slate-800 bg-[#0b101d] p-2.5 text-xs"
                >
                  <div className="text-slate-300">
                    <span className="font-semibold text-amber-300">You: </span>
                    {turn.learnerQuestion}
                  </div>
                  <div className="text-slate-100">
                    <span className="font-semibold text-sky-300">
                      Coach (L{turn.scaffoldLevel}):{" "}
                    </span>
                    {turn.coachReply}
                  </div>
                  <div
                    className={`text-[10px] ${
                      turn.guardrailIntercepted || turn.refusalPolicyApplied
                        ? "text-amber-300/95"
                        : "text-emerald-300/90"
                    }`}
                  >
                    {turn.guardrailIntercepted
                      ? "Spoiler blocked · Rewritten as Socratic hint"
                      : turn.refusalPolicyApplied
                        ? "No-spoiler policy · Redirected to counterexample"
                        : "Verified hint · Zero answer leakage"}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-2 flex flex-wrap gap-1.5">
            {quickQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={askingFollowUp}
                onClick={() => submitFollowUp(q)}
                className="rounded-lg border border-slate-700/90 bg-slate-900/80 px-2 py-1 text-[11px] text-slate-300 transition hover:border-sky-400/60 hover:text-sky-200 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submitFollowUp();
            }}
          >
            <input
              type="text"
              value={followUpInput}
              onChange={(e) => setFollowUpInput(e.target.value)}
              placeholder="Ask why the counterexample breaks your intuition (try asking for the answer!)..."
              className="flex-1 rounded-xl border border-slate-700/80 bg-[#0b101d] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={askingFollowUp || !followUpInput.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 border border-sky-500/40 transition hover:bg-sky-500/30 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              {askingFollowUp ? "..." : "Ask"}
            </button>
          </form>
          {followUpError && (
            <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-2.5 py-1.5 text-[11px] text-rose-200">
              <span className="font-semibold">Follow-up failed: </span>
              {followUpError}
            </div>
          )}
        </div>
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
