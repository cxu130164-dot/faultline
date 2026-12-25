"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Code2,
  Download,
  FlaskConical,
  KeyRound,
  Link2,
  Play,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { SCENARIO_CATALOG } from "@/lib/scenarios/catalog";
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
  ScenarioSpec,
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

const DOMAIN_BADGE: Record<ScenarioSpec["domain"], string> = {
  algorithms: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  "programming-models": "bg-violet-500/15 text-violet-300 border-violet-500/30",
  probability: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  "causal-data": "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

export function FaultLineApp() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("sandbox");
  const [scenarioId, setScenarioId] = useState<string>(SCENARIO_CATALOG[0].id);
  const scenario = useMemo(
    () => SCENARIO_CATALOG.find((s) => s.id === scenarioId) ?? SCENARIO_CATALOG[0],
    [scenarioId]
  );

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
  // 请求序号与会话版本号：防止快速切换场景/预设时旧异步响应覆写新界面
  const mainRequestSeqRef = useRef(0);
  const sessionVersionRef = useRef(0);

  const runDiagnosis = useCallback(
    async (overrides?: {
      scenarioObj?: ScenarioSpec;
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
      const reqSeq = isFollowUp ? mainRequestSeqRef.current : ++mainRequestSeqRef.current;
      const turnIndexAtSend = dialogueTurns.length;
      const activeScaffold = overrides?.scaffoldOverride ?? scaffoldLevel;

      if (isFollowUp) {
        setAskingFollowUp(true);
        setFollowUpError(null);
      } else {
        setLoading(true);
        setDiagnosisError(null);
      }
      try {
        const cleanLlm = llmConfig.apiKey?.trim() ? llmConfig : undefined;
        const resp = await fetch("/api/diagnose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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

        // 若响应到达前已切换场景或发起更新请求，则安全丢弃陈旧响应
        if (isFollowUp) {
          if (reqSessionVersion !== sessionVersionRef.current) return;
        } else if (reqSeq !== mainRequestSeqRef.current) {
          return;
        }

        if (isFollowUp && overrides?.followUpOverride) {
          // 保留顶部原始主诊断与 Socratic 提示不被覆盖，仅更新追踪记录与多轮对话气泡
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
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Network timeout while contacting diagnostic sandbox. Please try again.";
        if (isFollowUp) {
          if (reqSessionVersion === sessionVersionRef.current) {
            setFollowUpError(message);
          }
        } else if (reqSeq === mainRequestSeqRef.current) {
          setDiagnosisError(message);
        }
      } finally {
        if (isFollowUp) {
          if (reqSessionVersion === sessionVersionRef.current) {
            setAskingFollowUp(false);
          }
        } else if (reqSeq === mainRequestSeqRef.current) {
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

  // 切换场景时严格重置输入、脚手架层级、剧透测试开关与追问对话，按需同步地址栏参数
  function handleSelectScenario(
    next: ScenarioSpec,
    presetId?: string,
    options?: { syncUrl?: boolean }
  ) {
    sessionVersionRef.current += 1;
    setScenarioId(next.id);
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

  // 初次挂载解析白名单分享链接参数并自动运行初始诊断
  useEffect(() => {
    const parsed = parseShareParams(window.location.search);
    setActiveTab(parsed.tab);
    const initialScenario =
      (parsed.scenarioId
        ? SCENARIO_CATALOG.find((s) => s.id === parsed.scenarioId)
        : undefined) ?? SCENARIO_CATALOG[0];
    handleSelectScenario(initialScenario, parsed.presetId, { syncUrl: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 将已通过 Teach-Back 的误区同步反映到当前贝叶斯图谱状态上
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
    <div className="min-h-screen pb-14">
      {/* 顶部科研工作台导航栏 */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#090d16]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6 xl:flex-nowrap">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/40 bg-gradient-to-br from-sky-500/25 to-amber-500/20 shadow-inner">
              <Activity className="h-5 w-5 text-sky-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">
                  FaultLine
                </h1>
                <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                  Build Beyond the Right Answer
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Misconception-Driven Interactive Debugger · Multi-Agent Socratic Sandbox
              </p>
            </div>
          </div>

          {/* 3 大主视图切换 */}
          <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0e1424] p-1">
            {[
              { id: "sandbox" as const, label: "Diagnostic Sandbox", icon: FlaskConical },
              { id: "custom" as const, label: "Custom Code Lab", icon: Code2 },
              { id: "benchmark" as const, label: "Evaluation (48 Samples)", icon: BarChart3 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === item.id
                      ? "bg-sky-500/20 text-sky-200 shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* 分享链接 + 引擎状态与可选 BYOK LLM 设置按钮 */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/90 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-400/60"
              title="Copy shareable scenario link for classroom use"
            >
              <Link2 className="h-3.5 w-3.5 text-amber-300" />
              <span>{shareNotice ? "Copied" : "Share"}</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-700/90 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-400/60"
            >
              <KeyRound className="h-3.5 w-3.5 text-sky-400" />
              <span>
                {llmConfig.apiKey?.trim()
                  ? `Live LLM (${llmConfig.model})`
                  : "Instant Deterministic Mode"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6">
        {shareNotice && (
          <div className="mb-3 rounded-xl border border-amber-500/35 bg-amber-950/30 px-3.5 py-2 text-xs text-amber-200">
            {shareNotice}
          </div>
        )}
        {activeTab === "sandbox" && (
          <div className="space-y-5">
            {/* 8 大跨学科场景选择条（4x2 网格） */}
            <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {SCENARIO_CATALOG.map((item) => {
                const isSelected = item.id === scenario.id;
                const isVerified = (verifiedMisconceptions[item.id]?.length ?? 0) > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectScenario(item)}
                    className={`group rounded-xl border p-3 text-left transition-all ${
                      isSelected
                        ? "border-sky-400/75 bg-sky-950/35 shadow-md shadow-sky-500/10"
                        : "border-slate-800/90 bg-[#111827]/80 hover:border-slate-700 hover:bg-[#151e31]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${DOMAIN_BADGE[item.domain]}`}
                      >
                        {item.domain}
                      </span>
                      {isVerified && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs font-semibold leading-snug text-slate-100">
                      {item.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                      {item.subtitle}
                    </p>
                  </button>
                );
              })}
            </section>

            {/* 主诊断工作台：左栏学生交互 + 右栏认知图谱/反例/多Agent透视 */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* 左栏 */}
              <div className="space-y-4 lg:col-span-6">
                <div className="rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        {scenario.title}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {scenario.prompt}
                      </p>
                    </div>
                  </div>

                  {/* Right-Answer Illusion 钩子条 */}
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-xs text-amber-100/90">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <span className="font-semibold text-amber-300">
                        Why standard tests mislead:{" "}
                      </span>
                      {scenario.illusionHook}
                    </div>
                  </div>

                  {/* 代码型场景工作区 */}
                  {scenario.mode === "code" && scenario.codePresets && (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-slate-400">
                          Try preset:
                        </span>
                        {scenario.codePresets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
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
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              code === preset.code
                                ? "border-sky-400/70 bg-sky-500/20 text-sky-200"
                                : preset.tag === "fixed"
                                  ? "border-emerald-500/30 bg-emerald-950/30 text-emerald-300 hover:border-emerald-400/60"
                                  : "border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-600"
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-400">
                          Student Code (JavaScript · Executed in Isolated VM Sandbox)
                        </label>
                        <textarea
                          rows={11}
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          spellCheck={false}
                          className="code-editor w-full rounded-xl border border-slate-700/90 bg-[#080c17] p-3 text-xs leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-400">
                          Your Reasoning Assumption (Optional)
                        </label>
                        <input
                          type="text"
                          value={studentAssumption}
                          onChange={(e) => setStudentAssumption(e.target.value)}
                          className="w-full rounded-xl border border-slate-700/80 bg-[#0b101d] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
                        />
                      </div>

                      {/* 表面样例测试对比条（凸显 Right-Answer Illusion！） */}
                      {diagnosis && diagnosis.surfaceOutcomes.length > 0 && (
                        <div className="rounded-xl border border-slate-800 bg-[#0b101d] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-200">
                              Surface Sample Tests: {diagnosis.surfacePassCount}/
                              {diagnosis.surfaceTotalCount} Passed
                            </span>
                            {diagnosis.illusionTriggered && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/50 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-300">
                                <ShieldAlert className="h-3 w-3" />
                                Right-Answer Illusion Exposed
                              </span>
                            )}
                          </div>
                          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                            {diagnosis.surfaceOutcomes.map((s) => (
                              <div
                                key={s.id}
                                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] ${
                                  s.passed
                                    ? "border-emerald-500/30 bg-emerald-950/25 text-emerald-200"
                                    : "border-rose-500/30 bg-rose-950/25 text-rose-200"
                                }`}
                              >
                                {s.passed ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                                )}
                                <span className="leading-snug">{s.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 推理型场景工作区（概率/因果统计） */}
                  {scenario.mode === "reasoning" && scenario.reasoningSpec && (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-slate-400">
                          Try preset:
                        </span>
                        {scenario.reasoningSpec.reasoningPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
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
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              Math.abs(reasoningValue - p.value) < 0.2
                                ? "border-sky-400/70 bg-sky-500/20 text-sky-200"
                                : "border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-600"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="rounded-xl border border-slate-800 bg-[#0b101d] p-3">
                        <div className="flex items-center justify-between text-xs">
                          <label className="font-medium text-slate-200">
                            {scenario.reasoningSpec.questionMetricLabel}
                          </label>
                          <span className="font-mono text-base font-bold text-sky-300">
                            {reasoningValue}
                            {scenario.reasoningSpec.unit}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={0.5}
                          value={reasoningValue}
                          onChange={(e) => setReasoningValue(Number(e.target.value))}
                          className="mt-2 w-full accent-sky-400"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-slate-400">
                          Select the intuition that best matches your reasoning:
                        </label>
                        {scenario.reasoningSpec.hypothesisChoices.map((hyp) => (
                          <label
                            key={hyp.id}
                            className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs transition ${
                              hypothesisId === hyp.id
                                ? "border-sky-400/70 bg-sky-500/15 text-slate-100"
                                : "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700"
                            }`}
                          >
                            <input
                              type="radio"
                              name="reasoning-hyp"
                              checked={hypothesisId === hyp.id}
                              onChange={() => setHypothesisId(hyp.id)}
                              className="mt-0.5 accent-sky-400"
                            />
                            <span>{hyp.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 运行诊断操作栏 + 导出学习报告 + 防泄题护栏现场测试开关 */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={simulateLeak}
                        onChange={(e) => setSimulateLeak(e.target.checked)}
                        className="accent-rose-400"
                      />
                      <span>Test Anti-Leakage Guardrail (simulate spoiler draft)</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      {diagnosis && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleExportReport("md")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-sky-400/60 hover:text-sky-200"
                          >
                            <Download className="h-3.5 w-3.5 text-sky-400" />
                            Export .md
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportReport("json")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-sky-400/60 hover:text-sky-200"
                          >
                            <Download className="h-3.5 w-3.5 text-amber-400" />
                            .json
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void runDiagnosis()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        {loading ? "Diagnosing..." : "Diagnose Mental Model"}
                      </button>
                    </div>
                  </div>
                  {diagnosisError && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/45 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
                      <span>
                        <strong className="text-rose-300">Diagnostic Error: </strong>
                        {diagnosisError}
                      </span>
                      <button
                        type="button"
                        onClick={() => void runDiagnosis()}
                        className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {exportNotice && (
                    <div className="mt-2 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-3 py-1.5 text-[11px] text-emerald-200">
                      {exportNotice}
                    </div>
                  )}

                  {/* AST 静态信号徽章条 */}
                  {diagnosis?.astReport && diagnosis.astReport.signals.length > 0 && (
                    <div className="mt-3 rounded-xl border border-slate-800 bg-[#0b101d] p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Acorn AST Static Fault Signals (Cyclomatic=
                        {diagnosis.astReport.cyclomaticComplexity})
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {diagnosis.astReport.signals.map((sig) => (
                          <div
                            key={sig.signalId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-950/30 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="text-rose-200">{sig.label}</span>
                            <code className="text-[10px] text-slate-400">
                              Line {sig.line}: {sig.snippet}
                            </code>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Stage 3: Teach-Back 反向验证面板 */}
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
              </div>

              {/* 右栏：反例击穿 + 交互式贝叶斯误区图谱 + Socratic & 4-Agent Inspector */}
              <div className="space-y-4 lg:col-span-6">
                {diagnosis ? (
                  <>
                    <CounterexampleVisualizer
                      counterexample={diagnosis.verifiedCounterexample}
                      allVerifiedPass={diagnosis.allVerifiedPass}
                    />

                    {enhancedGraph && <BayesianGraphCanvas graph={enhancedGraph} />}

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
                  </>
                ) : diagnosisError ? (
                  <div className="rounded-2xl border border-rose-500/40 bg-rose-950/20 p-8 text-center">
                    <p className="text-sm font-semibold text-rose-200">
                      Unable to complete initial diagnosis
                    </p>
                    <p className="mt-1 text-xs text-rose-200/80">{diagnosisError}</p>
                    <button
                      type="button"
                      onClick={() => void runDiagnosis()}
                      className="mt-4 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                    >
                      Retry Diagnosis
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-800 bg-[#111827]/90 p-10 text-center text-sm text-slate-400">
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

      {/* 可选 BYOK LLM 设置弹窗 */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111827] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">
                  Optional Live LLM Configuration (BYOK)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              FaultLine runs 100% locally and deterministically without any API key. To augment Socratic wording with a live LLM (OpenAI, Gemini OpenAI-compat, OpenRouter, or DeepSeek), enter a key below — every LLM output is still audited by our deterministic Anti-Leakage Guardrail.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-300">API Key</label>
                <input
                  type="password"
                  value={llmConfig.apiKey ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, apiKey: e.target.value }))
                  }
                  placeholder="sk-... (leave blank for Instant Deterministic Mode)"
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300">Base URL</label>
                <input
                  type="text"
                  value={llmConfig.baseUrl ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, baseUrl: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300">Model</label>
                <input
                  type="text"
                  value={llmConfig.model ?? ""}
                  onChange={(e) =>
                    setLlmConfig((c) => ({ ...c, model: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0b101d] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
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
                className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Reset to Offline Mode
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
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
