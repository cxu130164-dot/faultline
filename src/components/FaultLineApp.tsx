"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Download,
  FlaskConical,
  GraduationCap,
  KeyRound,
  Link2,
  Play,
  ShieldBan,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import {
  buildShareUrl,
  parseShareParams,
  type FaultLineTab,
} from "@/lib/scenarios/share-link";
import {
  buildDiagnosticReportJson,
  buildDiagnosticReportMarkdown,
} from "@/lib/engine/report-exporter";
import type {
  DiagnoseResponse,
  LlmConfig,
  PublicScenarioSpec,
} from "@/lib/engine/types";
import { BayesianGraphCanvas } from "./BayesianGraphCanvas";
import { BenchmarkView } from "./BenchmarkView";
import { CounterexampleVisualizer } from "./CounterexampleVisualizer";
import { CustomLabView } from "./CustomLabView";
import {
  MultiAgentInspector,
  type SocraticDialogueTurn,
} from "./MultiAgentInspector";
import { TeachBackPanel } from "./TeachBackPanel";

type ActiveTab = FaultLineTab;
type InspectorTab = "counterexample" | "coach" | "teachback";

const DOMAIN_LABEL: Record<PublicScenarioSpec["domain"], string> = {
  algorithms: "Algorithms",
  "programming-models": "Programming Models",
  probability: "Probability",
  "causal-data": "Causal Data",
};

interface FaultLineAppProps {
  scenarios: PublicScenarioSpec[];
}

export function FaultLineApp({ scenarios }: FaultLineAppProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("sandbox");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("counterexample");
  const [scenarioId, setScenarioId] = useState<string>(scenarios[0].id);
  const [showAllScenarios, setShowAllScenarios] = useState<boolean>(false);

  const scenario = useMemo(
    () => scenarios.find((s) => s.id === scenarioId) ?? scenarios[0],
    [scenarios, scenarioId]
  );

  // 首屏默认只显示 4 张核心场景卡以降低视觉噪声，保证主编辑器直达首屏；
  // 若当前选中项位于后 4 张中则自动纳入可见或展开。
  const visibleScenarios = useMemo(() => {
    if (showAllScenarios || scenarios.length <= 4) return scenarios;
    const topFour = scenarios.slice(0, 4);
    if (topFour.some((s) => s.id === scenario.id)) {
      return topFour;
    }
    return [...scenarios.slice(0, 3), scenario];
  }, [scenarios, showAllScenarios, scenario]);

  // 学生输入状态
  const [code, setCode] = useState<string>(scenario.codePresets?.[0]?.code ?? "");
  const [studentAssumption, setStudentAssumption] = useState<string>(
    scenario.codePresets?.[0]?.studentAssumption ?? ""
  );
  const [reasoningValue, setReasoningValue] = useState<number>(
    scenario.reasoningSpec?.intuitiveWrongDefault ?? 99
  );
  const [hypothesisId, setHypothesisId] = useState<string>(
    scenario.reasoningSpec?.hypothesisChoices[0]?.id ?? ""
  );
  const [scaffoldLevel, setScaffoldLevel] = useState<1 | 2 | 3>(1);
  const [simulateLeak, setSimulateLeak] = useState<boolean>(false);

  // 可选 BYOK LLM 设置（不填也可 100% 离线确定性体验）
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llmConfig, setLlmConfig] = useState<LlmConfig>({
    apiKey: "",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  });

  // 诊断结果、多轮追问对话、错误提示与已通过 Teach-Back 验证的误区集合
  const [loading, setLoading] = useState(false);
  const [askingFollowUp, setAskingFollowUp] = useState(false);
  const [diagnosisError, setDiagnosisError] = useState<string | null>(null);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnoseResponse | null>(null);
  const [dialogueTurns, setDialogueTurns] = useState<SocraticDialogueTurn[]>([]);
  const [verifiedMisconceptions, setVerifiedMisconceptions] = useState<
    Record<string, string[]>
  >({});
  const [shareNotice, setShareNotice] = useState<string | null>(null);

  // 请求序号、会话版本号与追问中断器（彻底防止旧主诊断或同场景旧追问响应乱序覆盖新状态）
  const mainRequestSeqRef = useRef(0);
  const sessionVersionRef = useRef(0);
  const followUpAbortRef = useRef<AbortController | null>(null);

  const runDiagnosis = useCallback(
    async (overrides?: {
      scenarioObj?: PublicScenarioSpec;
      codeOverride?: string;
      reasoningValOverride?: number;
      hypothesisOverride?: string;
      assumptionOverride?: string;
      scaffoldOverride?: 1 | 2 | 3;
      simulateLeakOverride?: boolean;
      followUpOverride?: string;
    }) => {
      const targetScenario = overrides?.scenarioObj ?? scenario;
      const isFollowUp = Boolean(overrides?.followUpOverride?.trim());
      const reqSessionVersion = sessionVersionRef.current;

      let reqMainSeq: number;
      let controller: AbortController | undefined;

      if (isFollowUp) {
        reqMainSeq = mainRequestSeqRef.current;
        followUpAbortRef.current?.abort();
        controller = new AbortController();
        followUpAbortRef.current = controller;
        setAskingFollowUp(true);
        setFollowUpError(null);
      } else {
        // 发起新主诊断时立即作废并中止一切同场景在途追问请求（F-10 修复）
        followUpAbortRef.current?.abort();
        followUpAbortRef.current = null;
        setAskingFollowUp(false);
        setFollowUpError(null);
        reqMainSeq = ++mainRequestSeqRef.current;
        setLoading(true);
        setDiagnosisError(null);
      }

      const turnIndexAtSend = dialogueTurns.length;
      const activeScaffold = overrides?.scaffoldOverride ?? scaffoldLevel;

      try {
        const cleanLlm = llmConfig.apiKey?.trim() ? llmConfig : undefined;
        const resp = await fetch("/api/diagnose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller?.signal,
          body: JSON.stringify({
            scenarioId: targetScenario.id,
            code:
              targetScenario.mode === "code"
                ? (overrides?.codeOverride ?? code)
                : undefined,
            reasoningValue:
              targetScenario.mode === "reasoning"
                ? (overrides?.reasoningValOverride ?? reasoningValue)
                : undefined,
            hypothesisId:
              targetScenario.mode === "reasoning"
                ? (overrides?.hypothesisOverride ?? hypothesisId)
                : undefined,
            studentAssumption: overrides?.assumptionOverride ?? studentAssumption,
            scaffoldLevel: activeScaffold,
            studentFollowUp: overrides?.followUpOverride,
            followUpTurnIndex: isFollowUp ? turnIndexAtSend : undefined,
            simulateDraftLeakage: overrides?.simulateLeakOverride ?? simulateLeak,
            llmConfig: cleanLlm,
          }),
        });
        const data = (await resp.json().catch(() => null)) as
          | (DiagnoseResponse & { error?: string })
          | null;
        if (!resp.ok || !data || !data.bayesianGraph) {
          throw new Error(
            data?.error ?? `Diagnostic request failed (HTTP ${resp.status}). Please retry.`
          );
        }

        // 同时核对会话版本和主诊断序号，陈旧响应一律静默丢弃
        if (
          reqSessionVersion !== sessionVersionRef.current ||
          reqMainSeq !== mainRequestSeqRef.current
        ) {
          return;
        }

        if (isFollowUp && overrides?.followUpOverride) {
          setDiagnosis((prev) =>
            prev
              ? {
                  ...prev,
                  agentTrace: data.agentTrace,
                  totalDurationMs: data.totalDurationMs,
                }
              : data
          );
          const isRefusal = /won't hand over|spoiler locked/i.test(
            data.socraticMessage
          );
          const displayedScaffold = isRefusal
            ? ((turnIndexAtSend === 0 ? 2 : 3) as 1 | 2 | 3)
            : (Math.min(3, Math.max(activeScaffold, 1) + 1 + turnIndexAtSend) as
                | 1
                | 2
                | 3);
          setDialogueTurns((prev) => [
            ...prev,
            {
              id: `${Date.now()}-${prev.length}`,
              learnerQuestion: overrides.followUpOverride!,
              coachReply: data.socraticMessage,
              guardrailIntercepted: data.guardrail.leakageDetected,
              refusalPolicyApplied: isRefusal,
              scaffoldLevel: displayedScaffold,
            },
          ]);
        } else {
          setDiagnosis(data);
          // 若主动模拟泄题触发护栏拦截，直接切到 Coach & Graph 面板呈现拦截证据
          if (overrides?.simulateLeakOverride ?? simulateLeak) {
            setInspectorTab("coach");
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Network timeout while contacting diagnostic sandbox. Please try again.";
        if (isFollowUp) {
          if (
            reqSessionVersion === sessionVersionRef.current &&
            reqMainSeq === mainRequestSeqRef.current
          ) {
            setFollowUpError(message);
          }
        } else if (
          reqSessionVersion === sessionVersionRef.current &&
          reqMainSeq === mainRequestSeqRef.current
        ) {
          setDiagnosisError(message);
        }
      } finally {
        if (isFollowUp) {
          if (
            reqSessionVersion === sessionVersionRef.current &&
            reqMainSeq === mainRequestSeqRef.current
          ) {
            setAskingFollowUp(false);
          }
        } else if (
          reqSessionVersion === sessionVersionRef.current &&
          reqMainSeq === mainRequestSeqRef.current
        ) {
          setLoading(false);
        }
      }
    },
    [
      scenario,
      code,
      reasoningValue,
      hypothesisId,
      studentAssumption,
      scaffoldLevel,
      simulateLeak,
      llmConfig,
      dialogueTurns.length,
    ]
  );

  function handleSelectScenario(
    next: PublicScenarioSpec,
    presetId?: string,
    options?: { syncUrl?: boolean }
  ) {
    followUpAbortRef.current?.abort();
    followUpAbortRef.current = null;
    sessionVersionRef.current += 1;
    setScenarioId(next.id);
    setInspectorTab("counterexample");
    setScaffoldLevel(1);
    setSimulateLeak(false);
    setDialogueTurns([]);
    setDiagnosisError(null);
    setFollowUpError(null);
    setAskingFollowUp(false);

    if (
      options?.syncUrl !== false &&
      typeof window !== "undefined" &&
      window.location.search
    ) {
      const synced = buildShareUrl(window.location.origin, window.location.pathname, {
        tab: "sandbox",
        scenarioId: next.id,
        presetId,
      });
      window.history.replaceState(null, "", synced);
    }

    if (next.mode === "code") {
      const preset =
        (presetId ? next.codePresets?.find((p) => p.id === presetId) : undefined) ??
        next.codePresets?.[0];
      const nextCode = preset?.code ?? "";
      const nextAssumption = preset?.studentAssumption ?? "";
      setCode(nextCode);
      setStudentAssumption(nextAssumption);
      void runDiagnosis({
        scenarioObj: next,
        codeOverride: nextCode,
        assumptionOverride: nextAssumption,
        scaffoldOverride: 1,
        simulateLeakOverride: false,
      });
    } else {
      const rSpec = next.reasoningSpec!;
      const preset =
        (presetId
          ? rSpec.reasoningPresets.find((p) => p.id === presetId)
          : undefined) ?? rSpec.reasoningPresets[0];
      const nextVal = preset?.value ?? rSpec.intuitiveWrongDefault;
      const nextHyp = preset?.hypothesisId ?? rSpec.hypothesisChoices[0]?.id ?? "";
      const nextAssump = preset?.explanation ?? "";
      setReasoningValue(nextVal);
      setHypothesisId(nextHyp);
      setStudentAssumption(nextAssump);
      void runDiagnosis({
        scenarioObj: next,
        reasoningValOverride: nextVal,
        hypothesisOverride: nextHyp,
        assumptionOverride: nextAssump,
        scaffoldOverride: 1,
        simulateLeakOverride: false,
      });
    }
  }

  useEffect(() => {
    const parsed = parseShareParams(window.location.search);
    setActiveTab(parsed.tab);
    const initialScenario =
      (parsed.scenarioId
        ? scenarios.find((s) => s.id === parsed.scenarioId)
        : undefined) ?? scenarios[0];
    handleSelectScenario(initialScenario, parsed.presetId, { syncUrl: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enhancedGraph = useMemo(() => {
    if (!diagnosis) return null;
    const verifiedIds = new Set(verifiedMisconceptions[scenario.id] ?? []);
    if (verifiedIds.size === 0) return diagnosis.bayesianGraph;
    const nodes = diagnosis.bayesianGraph.nodes.map((n) => {
      if (n.kind === "misconception" && verifiedIds.has(n.id)) {
        return {
          ...n,
          posterior: 0.04,
          status: "verified" as const,
          evidenceTrail: [
            ...n.evidenceTrail,
            "Verified via Stage 3 Teach-Back transfer challenge -> 4.0%",
          ],
        };
      }
      if (n.kind === "concept" && diagnosis.allVerifiedPass) {
        return {
          ...n,
          posterior: 0.96,
          status: "verified" as const,
        };
      }
      return n;
    });
    return {
      ...diagnosis.bayesianGraph,
      nodes,
      overallMastery: diagnosis.allVerifiedPass
        ? ("verified" as const)
        : diagnosis.bayesianGraph.overallMastery,
    };
  }, [diagnosis, verifiedMisconceptions, scenario.id]);

  const activeMisconception = useMemo(() => {
    return (
      scenario.misconceptions.find(
        (m) => m.id === diagnosis?.activeMisconceptionId
      ) ?? scenario.misconceptions[0]
    );
  }, [scenario.misconceptions, diagnosis?.activeMisconceptionId]);

  const [exportNotice, setExportNotice] = useState<string | null>(null);

  function handleExportReport(format: "md" | "json") {
    if (!diagnosis) return;
    const verifiedIds = verifiedMisconceptions[scenario.id] ?? [];
    const content =
      format === "md"
        ? buildDiagnosticReportMarkdown(scenario, diagnosis, verifiedIds)
        : JSON.stringify(
            buildDiagnosticReportJson(scenario, diagnosis, verifiedIds),
            null,
            2
          );
    const mime =
      format === "md"
        ? "text/markdown;charset=utf-8"
        : "application/json;charset=utf-8";
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `faultline-report-${scenario.id}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportNotice(`Exported faultline-report-${scenario.id}.${format}`);
    window.setTimeout(() => setExportNotice(null), 2600);
  }

  function handleCopyShareLink() {
    const activePresetId =
      scenario.mode === "code"
        ? scenario.codePresets?.find((p) => p.code === code)?.id
        : scenario.reasoningSpec?.reasoningPresets.find(
            (p) => Math.abs(p.value - reasoningValue) < 0.2
          )?.id;
    const shareUrl = buildShareUrl(
      window.location.origin,
      window.location.pathname,
      {
        tab: activeTab,
        scenarioId: scenario.id,
        presetId: activePresetId,
      }
    );
    void navigator.clipboard?.writeText(shareUrl).catch(() => {});
    window.history.replaceState(null, "", shareUrl);
    const notice =
      activeTab === "custom"
        ? "Copied Custom Code Lab link (raw custom code is intentionally excluded)"
        : activeTab === "sandbox" && !activePresetId
          ? "Copied scenario link (custom code edits are not embedded for safety)"
          : "Classroom share link copied";
    setShareNotice(notice);
    window.setTimeout(() => setShareNotice(null), 2800);
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* 顶部工作台导航栏（390px 移动端零溢出自适应） */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-line bg-brand-tint">
              <Activity aria-hidden="true" className="h-5 w-5 text-brand" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-ink">
                  FaultLine
                </h1>
                <span className="rounded-full border border-pending-line bg-pending-tint px-2.5 py-0.5 text-xs font-medium text-pending-ink">
                  Build Beyond the Right Answer
                </span>
              </div>
              <p className="truncate text-xs text-ink-muted">
                Misconception-Driven Debugger · Multi-Agent Socratic Sandbox
              </p>
            </div>
          </div>

          {/* 3 大主视图切换（窄屏可自然折行不裁切） */}
          <nav
            aria-label="Primary workspace views"
            className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-line bg-inset p-1"
          >
            {[
              { id: "sandbox" as const, label: "Diagnostic Sandbox", icon: FlaskConical },
              { id: "custom" as const, label: "Custom Code Lab", icon: Code2 },
              { id: "benchmark" as const, label: "Evaluation (48 Samples)", icon: BarChart3 },
            ].map((item) => {
              const Icon = item.icon;
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => {
                    setActiveTab(item.id);
                    if (typeof window !== "undefined" && window.location.search) {
                      const synced = buildShareUrl(
                        window.location.origin,
                        window.location.pathname,
                        { tab: item.id, scenarioId: scenario.id }
                      );
                      window.history.replaceState(null, "", synced);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "bg-brand-tint text-brand-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* 分享链接 + 引擎状态按钮 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-ink"
              title="Copy shareable scenario link for classroom use"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />
              <span>{shareNotice ? "Copied" : "Share"}</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-ink"
            >
              <KeyRound aria-hidden="true" className="h-3.5 w-3.5 text-brand" />
              <span>
                {llmConfig.apiKey?.trim()
                  ? `Live LLM (${llmConfig.model})`
                  : "Instant Deterministic Mode"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-5 pb-12 sm:px-6">
        {shareNotice && (
          <div className="mb-4 rounded-lg border border-pending-line bg-pending-tint px-3.5 py-2 text-[13px] text-pending-ink">
            {shareNotice}
          </div>
        )}

        {activeTab === "sandbox" && (
          <div className="space-y-5">
            {/* 降噪场景切换栏：首屏默认 4 张双层信息卡，让主诊断工作台直接进入首屏 */}
            <section aria-label="Diagnostic scenarios" className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs uppercase tracking-wide text-ink-muted">
                  Curated Misconception Scenarios ({scenarios.length} across 4 disciplines)
                </p>
                {scenarios.length > 4 && (
                  <button
                    type="button"
                    aria-expanded={showAllScenarios}
                    onClick={() => setShowAllScenarios((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-brand-ink"
                  >
                    {showAllScenarios ? (
                      <>
                        <span>Show fewer scenarios</span>
                        <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        <span>Show all {scenarios.length} scenarios (+{scenarios.length - 4})</span>
                        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {visibleScenarios.map((item) => {
                  const isSelected = item.id === scenario.id;
                  const isVerified = (verifiedMisconceptions[item.id]?.length ?? 0) > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isSelected}
                      title={item.subtitle}
                      onClick={() => handleSelectScenario(item)}
                      className={`group rounded-2xl border p-3.5 text-left transition-colors ${
                        isSelected
                          ? "border-brand bg-brand-tint"
                          : "border-line bg-surface hover:border-line-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium uppercase tracking-wide text-ink-muted">
                          {DOMAIN_LABEL[item.domain]}
                        </span>
                        {isVerified && (
                          <CheckCircle2
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-verified"
                          />
                        )}
                      </div>
                      <p className="mt-1.5 text-[13px] font-semibold leading-snug text-ink">
                        {item.title}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 主诊断工作台：左栏学生交互 + 右栏反例/图谱/多Agent透视 */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* 左栏 */}
              <div className="space-y-5 lg:col-span-6">
                <section className="rounded-2xl border border-line bg-surface p-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-ink">{scenario.title}</h2>
                      <span className="rounded-full border border-line-strong bg-inset px-2.5 py-0.5 font-mono text-xs text-ink-muted">
                        {DOMAIN_LABEL[scenario.domain]}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                      {scenario.prompt}
                    </p>
                  </div>

                  {/* Right-Answer Illusion 钩子条 */}
                  <div className="mt-3.5 flex items-start gap-2.5 rounded-lg border border-pending-line bg-pending-tint px-3.5 py-2.5 text-[13px] text-ink-secondary">
                    <AlertTriangle
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-pending"
                    />
                    <div>
                      <span className="font-semibold text-pending-ink">
                        Why standard tests mislead:{" "}
                      </span>
                      {scenario.illusionHook}
                    </div>
                  </div>

                  {/* 代码型场景工作区 */}
                  {scenario.mode === "code" && scenario.codePresets && (
                    <div className="mt-4 space-y-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-ink-muted">
                          Try preset:
                        </span>
                        {scenario.codePresets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              followUpAbortRef.current?.abort();
                              followUpAbortRef.current = null;
                              sessionVersionRef.current += 1;
                              setDialogueTurns([]);
                              setFollowUpError(null);
                              setAskingFollowUp(false);
                              setCode(preset.code);
                              setStudentAssumption(preset.studentAssumption);
                              void runDiagnosis({
                                codeOverride: preset.code,
                                assumptionOverride: preset.studentAssumption,
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                              code === preset.code
                                ? "border-brand bg-brand-tint text-brand-ink"
                                : preset.tag === "fixed"
                                  ? "border-verified-line bg-verified-tint text-verified-ink hover:border-verified"
                                  : "border-line-strong bg-inset text-ink-secondary hover:border-brand hover:text-ink"
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label
                          htmlFor="student-code-editor"
                          className="mb-1.5 block text-xs font-medium text-ink-muted"
                        >
                          Student Code (JavaScript · Executed in Isolated Zero-Host VM Sandbox)
                        </label>
                        <textarea
                          id="student-code-editor"
                          rows={10}
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          spellCheck={false}
                          className="code-editor w-full rounded-lg border border-line-strong bg-code p-3.5 text-[13px] leading-relaxed text-ink focus:border-brand"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="student-assumption-input"
                          className="mb-1.5 block text-xs font-medium text-ink-muted"
                        >
                          Your Reasoning Assumption (Optional)
                        </label>
                        <input
                          id="student-assumption-input"
                          type="text"
                          value={studentAssumption}
                          onChange={(e) => setStudentAssumption(e.target.value)}
                          className="w-full rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink focus:border-brand"
                        />
                      </div>

                      {/* 表面样例测试对比条 */}
                      {diagnosis && diagnosis.surfaceOutcomes.length > 0 && (
                        <div className="rounded-lg border border-line bg-inset p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-ink">
                              Surface Sample Tests: {diagnosis.surfacePassCount}/
                              {diagnosis.surfaceTotalCount} Passed
                            </span>
                            {diagnosis.illusionTriggered && (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-fault-line bg-fault-tint px-2.5 py-0.5 text-xs font-semibold text-fault-ink">
                                <ShieldBan aria-hidden="true" className="h-3.5 w-3.5" />
                                Right-Answer Illusion Exposed
                              </span>
                            )}
                          </div>
                          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {diagnosis.surfaceOutcomes.map((s) => (
                              <div
                                key={s.id}
                                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs ${
                                  s.passed
                                    ? "border-verified-line bg-verified-tint text-verified-ink"
                                    : "border-fault-line bg-fault-tint text-fault-ink"
                                }`}
                              >
                                {s.passed ? (
                                  <CheckCircle2
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 shrink-0 text-verified"
                                  />
                                ) : (
                                  <XCircle
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 shrink-0 text-fault"
                                  />
                                )}
                                <span className="leading-snug">{s.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 推理型场景工作区 */}
                  {scenario.mode === "reasoning" && scenario.reasoningSpec && (
                    <div className="mt-4 space-y-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-ink-muted">
                          Try preset:
                        </span>
                        {scenario.reasoningSpec.reasoningPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              followUpAbortRef.current?.abort();
                              followUpAbortRef.current = null;
                              sessionVersionRef.current += 1;
                              setDialogueTurns([]);
                              setFollowUpError(null);
                              setAskingFollowUp(false);
                              setReasoningValue(p.value);
                              setHypothesisId(p.hypothesisId);
                              setStudentAssumption(p.explanation);
                              void runDiagnosis({
                                reasoningValOverride: p.value,
                                hypothesisOverride: p.hypothesisId,
                                assumptionOverride: p.explanation,
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                              Math.abs(reasoningValue - p.value) < 0.2
                                ? "border-brand bg-brand-tint text-brand-ink"
                                : "border-line-strong bg-inset text-ink-secondary hover:border-brand hover:text-ink"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="rounded-lg border border-line bg-inset p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                          <label
                            htmlFor="reasoning-slider"
                            className="font-medium text-ink"
                          >
                            {scenario.reasoningSpec.questionMetricLabel}
                          </label>
                          <span className="font-mono text-base font-bold text-brand-ink">
                            {reasoningValue}
                            {scenario.reasoningSpec.unit}
                          </span>
                        </div>
                        <input
                          id="reasoning-slider"
                          type="range"
                          min={0}
                          max={100}
                          step={0.5}
                          value={reasoningValue}
                          onChange={(e) => setReasoningValue(Number(e.target.value))}
                          className="mt-2.5 w-full accent-brand"
                        />
                      </div>

                      <fieldset className="space-y-2">
                        <legend className="block text-xs font-medium text-ink-muted">
                          Select the intuition that best matches your reasoning:
                        </legend>
                        {scenario.reasoningSpec.hypothesisChoices.map((hyp) => (
                          <label
                            key={hyp.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] transition-colors ${
                              hypothesisId === hyp.id
                                ? "border-brand bg-brand-tint text-ink"
                                : "border-line bg-inset text-ink-secondary hover:border-line-strong"
                            }`}
                          >
                            <input
                              type="radio"
                              name="reasoning-hyp"
                              checked={hypothesisId === hyp.id}
                              onChange={() => setHypothesisId(hyp.id)}
                              className="mt-1 accent-brand"
                            />
                            <span>{hyp.label}</span>
                          </label>
                        ))}
                      </fieldset>
                    </div>
                  )}

                  {/* 运行诊断操作栏 + 导出学习报告 + 护栏开关 */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={simulateLeak}
                        onChange={(e) => setSimulateLeak(e.target.checked)}
                        className="accent-fault"
                      />
                      <span>Test Anti-Leakage Guardrail (simulate spoiler draft)</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      {diagnosis && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleExportReport("md")}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-inset px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-brand-ink"
                          >
                            <Download aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />
                            <span>Export .md</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportReport("json")}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-inset px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-brand-ink"
                          >
                            <Download aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted" />
                            <span>.json</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void runDiagnosis()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        <Play aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{loading ? "Diagnosing..." : "Diagnose Mental Model"}</span>
                      </button>
                    </div>
                  </div>

                  {diagnosisError && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-fault-line bg-fault-tint px-3.5 py-2.5 text-[13px] text-fault-ink">
                      <span>
                        <strong>Diagnostic Error: </strong>
                        {diagnosisError}
                      </span>
                      <button
                        type="button"
                        onClick={() => void runDiagnosis()}
                        className="rounded-lg border border-fault-line bg-surface px-2.5 py-1 text-xs font-semibold text-fault-ink hover:border-fault"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {exportNotice && (
                    <div className="mt-2.5 rounded-lg border border-verified-line bg-verified-tint px-3.5 py-2 text-xs text-verified-ink">
                      {exportNotice}
                    </div>
                  )}

                  {/* AST 静态信号徽章条 */}
                  {diagnosis?.astReport && diagnosis.astReport.signals.length > 0 && (
                    <div className="mt-3.5 rounded-lg border border-line bg-inset p-3.5">
                      <div className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">
                        Acorn AST Static Fault Signals (Cyclomatic=
                        {diagnosis.astReport.cyclomaticComplexity})
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {diagnosis.astReport.signals.map((sig) => (
                          <div
                            key={sig.signalId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-fault-line bg-fault-tint px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-fault-ink">{sig.label}</span>
                            <code className="text-xs text-ink-secondary">
                              Line {sig.line}: {sig.snippet}
                            </code>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* 右栏：3-Step 分段引导工作台（收拢首屏高度，告别长卷瀑布流堆砌） */}
              <div className="space-y-4 lg:col-span-6">
                {diagnosis ? (
                  <>
                    <div
                      role="tablist"
                      aria-label="Diagnostic workbench stages"
                      className="grid grid-cols-3 gap-1.5 rounded-2xl border border-line bg-inset p-1.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={inspectorTab === "counterexample"}
                        onClick={() => setInspectorTab("counterexample")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
                          inspectorTab === "counterexample"
                            ? "border border-brand-line bg-brand-tint text-brand-ink"
                            : "border border-transparent text-ink-muted hover:text-ink"
                        }`}
                      >
                        <span className="font-mono text-xs opacity-75">01</span>
                        <span className="truncate">Counterexample</span>
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={inspectorTab === "coach"}
                        onClick={() => setInspectorTab("coach")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
                          inspectorTab === "coach"
                            ? "border border-brand-line bg-brand-tint text-brand-ink"
                            : "border border-transparent text-ink-muted hover:text-ink"
                        }`}
                      >
                        <span className="font-mono text-xs opacity-75">02</span>
                        <span className="truncate">Coach &amp; Graph</span>
                        {diagnosis.guardrail.leakageDetected && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-fault" />
                        )}
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={inspectorTab === "teachback"}
                        onClick={() => setInspectorTab("teachback")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
                          inspectorTab === "teachback"
                            ? "border border-brand-line bg-brand-tint text-brand-ink"
                            : "border border-transparent text-ink-muted hover:text-ink"
                        }`}
                      >
                        <span className="font-mono text-xs opacity-75">03</span>
                        <span className="truncate">Teach-Back</span>
                        {(verifiedMisconceptions[scenario.id]?.length ?? 0) > 0 ? (
                          <CheckCircle2
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 text-verified"
                          />
                        ) : diagnosis.readyForTeachBack ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-pending" />
                        ) : null}
                      </button>
                    </div>

                    {inspectorTab === "counterexample" && (
                      <div className="space-y-4">
                        <CounterexampleVisualizer
                          counterexample={diagnosis.verifiedCounterexample}
                          allVerifiedPass={diagnosis.allVerifiedPass}
                        />

                        {/* 首屏精炼苏格拉底引导卡（直给 L1 问题与下一步入口，兼顾一屏呼吸感） */}
                        <section className="rounded-2xl border border-line bg-surface p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Compass
                                aria-hidden="true"
                                className="h-4 w-4 shrink-0 text-brand"
                              />
                              <span className="text-xs font-semibold uppercase tracking-wide text-brand-ink">
                                Socratic Guidance · L{scaffoldLevel}
                              </span>
                            </div>
                            <span className="font-mono text-xs text-ink-muted">
                              4-Agent · {diagnosis.totalDurationMs}ms
                            </span>
                          </div>
                          <p className="mt-2 text-[13px] leading-relaxed text-ink">
                            {diagnosis.socraticMessage}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectorTab("coach")}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-inset px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand hover:text-brand-ink"
                            >
                              <span>Ask Socratic Coach &amp; Inspect Bayesian Graph</span>
                              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setInspectorTab("teachback")}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                diagnosis.readyForTeachBack
                                  ? "border-verified-line bg-verified-tint text-verified-ink hover:border-verified"
                                  : "border-line-strong bg-inset text-ink-secondary hover:border-line-strong hover:text-ink"
                              }`}
                            >
                              <GraduationCap aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>
                                {diagnosis.readyForTeachBack
                                  ? "Proceed to Stage 3 Teach-Back"
                                  : "Preview Stage 3 Teach-Back"}
                              </span>
                            </button>
                          </div>
                        </section>
                      </div>
                    )}

                    {inspectorTab === "coach" && (
                      <div className="space-y-4">
                        <MultiAgentInspector
                          socraticMessage={diagnosis.socraticMessage}
                          guardrail={diagnosis.guardrail}
                          agentTrace={diagnosis.agentTrace}
                          scaffoldLevel={scaffoldLevel}
                          totalDurationMs={diagnosis.totalDurationMs}
                          dialogueTurns={dialogueTurns}
                          askingFollowUp={askingFollowUp}
                          followUpError={followUpError}
                          onAskFollowUp={(q) => {
                            void runDiagnosis({ followUpOverride: q });
                          }}
                          onChangeScaffold={(lvl) => {
                            setScaffoldLevel(lvl);
                            void runDiagnosis({ scaffoldOverride: lvl });
                          }}
                        />

                        {enhancedGraph && <BayesianGraphCanvas graph={enhancedGraph} />}
                      </div>
                    )}

                    {inspectorTab === "teachback" && (
                      <TeachBackPanel
                        scenario={scenario}
                        misconception={activeMisconception}
                        unlocked={Boolean(diagnosis?.readyForTeachBack)}
                        llmConfig={llmConfig.apiKey?.trim() ? llmConfig : undefined}
                        onVerified={(misId) => {
                          setVerifiedMisconceptions((prev) => {
                            const list = prev[scenario.id] ?? [];
                            if (list.includes(misId)) return prev;
                            return { ...prev, [scenario.id]: [...list, misId] };
                          });
                        }}
                      />
                    )}
                  </>
                ) : diagnosisError ? (
                  <div className="rounded-2xl border border-fault-line bg-fault-tint p-8 text-center">
                    <p className="text-sm font-semibold text-fault-ink">
                      Unable to complete initial diagnosis
                    </p>
                    <p className="mt-1.5 text-[13px] text-ink-secondary">{diagnosisError}</p>
                    <button
                      type="button"
                      onClick={() => void runDiagnosis()}
                      className="mt-4 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-canvas hover:opacity-90"
                    >
                      Retry Diagnosis
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-ink-muted">
                    Initializing deterministic sandbox and multi-agent cognitive pipeline...
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "custom" && (
          <CustomLabView
            llmConfig={llmConfig.apiKey?.trim() ? llmConfig : undefined}
          />
        )}

        {activeTab === "benchmark" && <BenchmarkView />}
      </main>

      {/* 极简页脚（语义化 footer + 复现命令与源码声明） */}
      <footer className="border-t border-line bg-inset">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-muted sm:px-6">
          <span>
            FaultLine · Open-source Misconception-Driven Interactive Debugger (MIT License)
          </span>
          <span className="font-mono">
            Verify locally: <code className="text-ink-secondary">npm test &amp;&amp; npm run eval</code>
          </span>
        </div>
      </footer>

      {/* 可选 BYOK LLM 设置弹窗 */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="byok-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-line-strong bg-surface p-5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-brand" />
                <h2 id="byok-dialog-title" className="text-base font-semibold text-ink">
                  Optional Live LLM Configuration (BYOK)
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close configuration dialog"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-inset hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
              FaultLine runs 100% locally and deterministically without any API key. To augment Socratic wording with a live HTTPS OpenAI-compatible provider, enter credentials below — every reply is still audited by our Anti-Leakage Guardrail.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="byok-key" className="text-xs font-medium text-ink-secondary">
                  API Key
                </label>
                <input
                  id="byok-key"
                  type="password"
                  value={llmConfig.apiKey ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, apiKey: e.target.value }))
                  }
                  placeholder="sk-... (leave blank for Instant Deterministic Mode)"
                  className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 font-mono text-[13px] text-ink placeholder:text-ink-muted focus:border-brand"
                />
              </div>
              <div>
                <label htmlFor="byok-url" className="text-xs font-medium text-ink-secondary">
                  HTTPS Base URL
                </label>
                <input
                  id="byok-url"
                  type="text"
                  value={llmConfig.baseUrl ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, baseUrl: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 font-mono text-[13px] text-ink focus:border-brand"
                />
              </div>
              <div>
                <label htmlFor="byok-model" className="text-xs font-medium text-ink-secondary">
                  Model
                </label>
                <input
                  id="byok-model"
                  type="text"
                  value={llmConfig.model ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, model: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-line-strong bg-inset px-3 py-2 font-mono text-[13px] text-ink focus:border-brand"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setLlmConfig({
                    apiKey: "",
                    baseUrl: "https://api.openai.com/v1",
                    model: "gpt-4o-mini",
                  })
                }
                className="rounded-lg border border-line-strong px-3.5 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
              >
                Reset to Offline Mode
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                Save &amp; Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
