"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import type { BayesianGraphState, BayesianNodeState, MasteryStatus } from "@/lib/engine/types";

const STATUS_STYLES: Record<
  MasteryStatus,
  { border: string; bg: string; badge: string; bar: string; label: string }
> = {
  misconception: {
    border: "border-rose-500/70",
    bg: "bg-rose-950/45",
    badge: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    bar: "bg-rose-500",
    label: "Fault Active",
  },
  fragile: {
    border: "border-amber-400/70",
    bg: "bg-amber-950/35",
    badge: "bg-amber-500/20 text-amber-200 border-amber-400/40",
    bar: "bg-amber-400",
    label: "Fragile (Needs Teach-Back)",
  },
  verified: {
    border: "border-emerald-400/70",
    bg: "bg-emerald-950/40",
    badge: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
    bar: "bg-emerald-400",
    label: "Verified Mastery",
  },
  unverified: {
    border: "border-slate-600/70",
    bg: "bg-slate-900/80",
    badge: "bg-slate-700/50 text-slate-300 border-slate-600/60",
    bar: "bg-sky-400",
    label: "Unverified",
  },
};

type CustomNodeData = {
  nodeState: BayesianNodeState;
  isSelected: boolean;
};

function CognitiveNodeCard({ data }: NodeProps<Node<CustomNodeData>>) {
  const { nodeState, isSelected } = data;
  const style = STATUS_STYLES[nodeState.status];
  const pct = Math.round(nodeState.posterior * 100);
  const deltaPct = Math.round(nodeState.delta * 100);
  const isFault = nodeState.kind === "misconception";

  return (
    <div
      className={`w-48 rounded-xl border px-3 py-2.5 shadow-lg backdrop-blur-sm transition-all ${style.border} ${style.bg} ${
        isSelected ? "ring-2 ring-sky-400/80" : ""
      }`}
    >
      <Handle
        type="target"
        position={isFault ? Position.Top : Position.Left}
        className="!h-2 !w-2 !border-slate-400 !bg-slate-900"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {nodeState.status === "misconception" ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          ) : nodeState.status === "verified" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          ) : nodeState.status === "fragile" ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          ) : (
            <HelpCircle className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {isFault ? nodeState.code ?? "Misconception" : "Concept"}
          </span>
        </div>
        <span
          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${style.badge}`}
        >
          {pct}%
        </span>
      </div>

      <p className="mt-1.5 text-xs font-semibold leading-snug text-slate-100">
        {nodeState.label}
      </p>

      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
        <div
          className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
        <span>{isFault ? "P(Fault | E)" : "P(Mastery | E)"}</span>
        <span
          className={
            deltaPct > 0
              ? isFault
                ? "text-rose-300"
                : "text-emerald-300"
              : deltaPct < 0
                ? isFault
                  ? "text-emerald-300"
                  : "text-rose-300"
                : "text-slate-400"
          }
        >
          {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs prior
        </span>
      </div>

      <Handle
        type="source"
        position={isFault ? Position.Bottom : Position.Right}
        className="!h-2 !w-2 !border-slate-400 !bg-slate-900"
      />
      {!isFault && (
        <Handle
          id="fault-out"
          type="source"
          position={Position.Bottom}
          className="!h-2 !w-2 !border-rose-400 !bg-slate-900"
        />
      )}
    </div>
  );
}

const nodeTypes = {
  cognitive: CognitiveNodeCard,
};

interface Props {
  graph: BayesianGraphState;
}

function AutoFitController({
  graphKey,
  containerRef,
}: {
  graphKey: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 200 });
    });
    return () => cancelAnimationFrame(raf);
  }, [graphKey, fitView]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      void fitView({ padding: 0.16, duration: 150 });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, fitView]);

  return null;
}

export function BayesianGraphCanvas({ graph }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    graph.topMisconceptionId ?? graph.nodes[0]?.id ?? null
  );

  const graphKey = useMemo(
    () => graph.nodes.map((n) => n.id).join("|"),
    [graph.nodes]
  );

  // 切换场景时自动重新聚焦到当前场景的主导误区节点
  useEffect(() => {
    setSelectedId(graph.topMisconceptionId ?? graph.nodes[0]?.id ?? null);
  }, [graphKey, graph.topMisconceptionId, graph.nodes]);

  const selectedNode = useMemo(() => {
    return (
      graph.nodes.find((n) => n.id === selectedId) ??
      graph.nodes.find((n) => n.id === graph.topMisconceptionId) ??
      graph.nodes[0]
    );
  }, [graph, selectedId]);

  const rfNodes: Node<CustomNodeData>[] = useMemo(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "cognitive",
        position: n.position,
        data: { nodeState: n, isSelected: selectedNode?.id === n.id },
      })),
    [graph.nodes, selectedNode?.id]
  );

  const rfEdges: Edge[] = useMemo(
    () =>
      graph.edges.map((e) => {
        const isFaultEdge = e.relation === "fault-on";
        return {
          id: e.id,
          source: e.source,
          sourceHandle: isFaultEdge ? "fault-out" : undefined,
          target: e.target,
          animated: isFaultEdge,
          style: isFaultEdge
            ? { stroke: "#fb7185", strokeWidth: 1.8, strokeDasharray: "5 4" }
            : { stroke: "#38bdf8", strokeWidth: 1.6 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isFaultEdge ? "#fb7185" : "#38bdf8",
          },
          label: isFaultEdge ? "fault-line" : "prereq",
          labelStyle: { fill: "#94a3b8", fontSize: 10 },
          labelBgStyle: { fill: "#0f172a", fillOpacity: 0.85 },
        };
      }),
    [graph.edges]
  );

  const overallStyle = STATUS_STYLES[graph.overallMastery];

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Bayesian Misconception Graph (BKT-M)
          </h3>
          <p className="text-xs text-slate-400">
            Click any concept or fault node to inspect its live Bayesian likelihood updates.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${overallStyle.badge}`}
        >
          Overall: {overallStyle.label}
        </span>
      </div>

      <div
        ref={containerRef}
        className="h-[340px] w-full overflow-hidden rounded-xl border border-slate-800 bg-[#0a0f1c]"
      >
        <ReactFlowProvider>
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.16 }}
            minZoom={0.45}
            maxZoom={1.35}
            onNodeClick={(_, node) => setSelectedId(node.id)}
          >
            <Background color="#1e293b" gap={20} size={1} />
            <Controls showInteractive={false} />
            <AutoFitController graphKey={graphKey} containerRef={containerRef} />
          </ReactFlow>
        </ReactFlowProvider>
      </div>

      {selectedNode && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#0c1220] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                {selectedNode.kind === "misconception"
                  ? selectedNode.code ?? "FAULT"
                  : "CONCEPT"}
              </span>
              <span className="text-xs font-semibold text-slate-100">
                {selectedNode.label}
              </span>
            </div>
            <span className="font-mono text-xs text-slate-300">
              Prior {(selectedNode.prior * 100).toFixed(0)}% → Posterior{" "}
              <strong className="text-sky-300">
                {(selectedNode.posterior * 100).toFixed(1)}%
              </strong>
            </span>
          </div>
          {selectedNode.cognitiveRoot && (
            <p className="mt-1.5 text-xs text-slate-400">
              <span className="font-medium text-slate-300">Cognitive Root:</span>{" "}
              {selectedNode.cognitiveRoot}
            </p>
          )}
          <div className="mt-2 space-y-1">
            {selectedNode.evidenceTrail.map((step, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 font-mono text-[11px] text-slate-300"
              >
                <span className="text-sky-400">#{idx + 1}</span>
                <span>{step}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
