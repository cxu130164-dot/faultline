"use client";

import React, { useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  MessageSquare,
  Send,
  ShieldBan,
  ShieldCheck,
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
  completed: "border-brand-line bg-brand-tint text-brand-ink",
  verified: "border-verified-line bg-verified-tint text-verified-ink",
  retried: "border-pending-line bg-pending-tint text-pending-ink",
  intercepted: "border-fault-line bg-fault-tint text-fault-ink",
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
    <div className="space-y-5">
      {/* Socratic Coach + Anti-Leakage Guardrail 卡片 */}
      <section className="rounded-2xl border border-brand-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Socratic Coach (Zero-Spoiler Guardrailed)
            </h2>
          </div>
          <div
            role="group"
            aria-label="Scaffold depth level"
            className="flex items-center gap-1 rounded-lg border border-line-strong bg-inset p-0.5 text-xs"
          >
            {([1, 2, 3] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-pressed={scaffoldLevel === lvl}
                onClick={() => onChangeScaffold(lvl)}
                className={`rounded-lg px-2.5 py-1 font-mono font-medium transition-colors ${
                  scaffoldLevel === lvl
                    ? "bg-brand-tint text-brand-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                L{lvl}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink">{socraticMessage}</p>

        {/* 防泄题护栏拦截实况展示 */}
        {guardrail.leakageDetected ? (
          <div className="mt-3.5 rounded-lg border border-fault-line bg-fault-tint p-3.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-fault-ink">
              <ShieldBan aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>
                Anti-Leakage Guardrail Intercepted Spoiler Draft (Score{" "}
                {guardrail.leakageScore})
              </span>
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-ink-secondary">
              {guardrail.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            {guardrail.originalDraft && (
              <details className="mt-2.5">
                <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink">
                  Inspect blocked spoiler draft
                </summary>
                <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-fault-line bg-code p-2.5 text-xs text-fault-ink line-through">
                  {guardrail.originalDraft}
                </pre>
              </details>
            )}
          </div>
        ) : (
          <div className="mt-3.5 flex items-center gap-2 text-xs text-verified-ink">
            <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>
              Guardrail audit passed (leakage score {guardrail.leakageScore} &lt; 0.34 threshold) — no spoiler patterns detected.
            </span>
          </div>
        )}

        {/* 多轮苏格拉底追问交互区 */}
        <div className="mt-4 border-t border-line pt-3.5">
          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">
            <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 text-brand" />
            <span>Ask Socratic Coach (Guardrailed Follow-Up)</span>
          </div>

          {dialogueTurns.length > 0 && (
            <div className="mt-2.5 max-h-52 space-y-2 overflow-y-auto pr-1">
              {dialogueTurns.map((turn) => (
                <div
                  key={turn.id}
                  className="space-y-1.5 rounded-lg border border-line bg-inset p-3 text-[13px]"
                >
                  <div className="text-ink-secondary">
                    <span className="font-semibold text-ink">You: </span>
                    {turn.learnerQuestion}
                  </div>
                  <div className="text-ink">
                    <span className="font-semibold text-brand-ink">
                      Coach (L{turn.scaffoldLevel}):{" "}
                    </span>
                    {turn.coachReply}
                  </div>
                  <div
                    className={`text-xs ${
                      turn.guardrailIntercepted || turn.refusalPolicyApplied
                        ? "text-pending-ink"
                        : "text-verified-ink"
                    }`}
                  >
                    {turn.guardrailIntercepted
                      ? "Spoiler blocked · Rewritten as Socratic hint"
                      : turn.refusalPolicyApplied
                        ? "No-spoiler policy · Redirected to counterexample"
                        : "Verified hint · No spoiler patterns detected"}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {quickQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={askingFollowUp}
                onClick={() => submitFollowUp(q)}
                className="rounded-lg border border-line-strong bg-inset px-2.5 py-1.5 text-xs text-ink-secondary transition-colors hover:border-brand hover:text-brand-ink disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="mt-2.5 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submitFollowUp();
            }}
          >
            <input
              type="text"
              aria-label="Follow-up question for Socratic Coach"
              value={followUpInput}
              onChange={(e) => setFollowUpInput(e.target.value)}
              placeholder="Ask why the counterexample breaks your intuition (try asking for the answer)..."
              className="min-w-0 flex-1 rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-muted focus:border-brand"
            />
            <button
              type="submit"
              disabled={askingFollowUp || !followUpInput.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-line bg-brand-tint px-3.5 py-2 text-xs font-semibold text-brand-ink transition-colors hover:border-brand disabled:opacity-40"
            >
              <Send aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{askingFollowUp ? "..." : "Ask"}</span>
            </button>
          </form>
          {followUpError && (
            <div className="mt-2 rounded-lg border border-fault-line bg-fault-tint px-3 py-2 text-xs text-fault-ink">
              <span className="font-semibold">Follow-up failed: </span>
              {followUpError}
            </div>
          )}
        </div>
      </section>

      {/* Live 4-Agent Multi-Agent Orchestration Inspector */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <button
          type="button"
          aria-expanded={traceExpanded}
          onClick={() => setTraceExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-lg text-left"
        >
          <div className="flex items-start gap-2.5">
            <Cpu aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
            <div>
              <h2 className="text-base font-semibold text-ink">
                Live Multi-Agent Orchestration Inspector
              </h2>
              <p className="mt-0.5 text-[13px] text-ink-muted">
                4 specialized agents coordinated with deterministic sandbox &amp; guardrail verifiers ·{" "}
                <span className="font-mono text-brand-ink">{totalDurationMs}ms</span>
              </p>
            </div>
          </div>
          {traceExpanded ? (
            <ChevronUp aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-muted" />
          ) : (
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-muted" />
          )}
        </button>

        {traceExpanded && (
          <div className="mt-3.5 space-y-2.5">
            {agentTrace.map((step) => (
              <div
                key={`${step.stepIndex}-${step.agentId}`}
                className="rounded-lg border border-line bg-inset p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-line-strong bg-surface font-mono text-xs font-semibold text-ink">
                      {step.stepIndex}
                    </span>
                    <Bot aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted" />
                    <span className="text-[13px] font-semibold text-ink">
                      {step.agentName}
                    </span>
                    <span className="hidden text-xs text-ink-muted sm:inline">
                      · {step.role}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-ink-muted">
                      {step.durationMs}ms
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${STATUS_BADGE[step.status]}`}
                    >
                      {step.status}
                    </span>
                  </div>
                </div>

                <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
                  {step.outputSummary}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {step.toolsUsed.map((tool) => (
                    <span
                      key={tool}
                      className="rounded-lg border border-line bg-code px-2 py-0.5 font-mono text-xs text-ink-secondary"
                    >
                      {tool}
                    </span>
                  ))}
                  {step.verifierNote && (
                    <span className="ml-auto font-mono text-xs text-pending-ink">
                      [{step.verifierNote}]
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
