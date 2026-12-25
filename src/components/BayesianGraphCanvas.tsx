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
import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react";
import type { BayesianGraphState, BayesianNodeState, MasteryStatus } from "@/lib/engine/types";

const STATUS_STYLES: Record<
  MasteryStatus,
  { border: string; bg: string; badge: string; bar: string; label: string }
> = {
  misconception: {
    border: "border-fault-line",
    bg: "bg-fault-tint",
    badge: "bg-fault-tint text-fault-ink border-fault-line",
    bar: "bg-fault",
    label: "Fault Active",
  },
  fragile: {
    border: "border-pending-line",
    bg: "bg-pending-tint",
    badge: "bg-pending-tint text-pending-ink border-pending-line",
    bar: "bg-pending",
    label: "Fragile (Needs Teach-Back)",
  },
  verified: {
    border: "border-verified-line",
    bg: "bg-verified-tint",
    badge: "bg-verified-tint text-verified-ink border-verified-line",
    bar: "bg-verified",
    label: "Verified Mastery",
  },
  unverified: {
    border: "border-line-strong",
    bg: "bg-surface",
    badge: "bg-inset text-ink-secondary border-line-strong",
    bar: "bg-ink-muted",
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
      className={`w-48 rounded-lg border px-3 py-2.5 transition-colors sm:w-56 ${style.border} ${style.bg} ${
        isSelected ? "ring-2 ring-brand" : ""
      }`}
    >
      <Handle
        type="target"
        position={isFault ? Position.Top : Position.Left}
        className="!h-2 !w-2 !border-line-strong !bg-canvas"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {nodeState.status === "misconception" ? (
            <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-fault" />
          ) : nodeState.status === "verified" ? (
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-verified" />
          ) : nodeState.status === "fragile" ? (
            <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-pending" />
          ) : (
            <HelpCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          )}
          <span className="font-mono text-xs font-medium uppercase tracking-wide text-ink-muted">
            {isFault ? nodeState.code ?? "Fault" : "Concept"}
          </span>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 font-mono text-xs font-medium ${style.badge}`}
        >
          {pct}%
        </span>
      </div>

      <p className="mt-1.5 text-[13px] font-semibold leading-snug text-ink">
        {nodeState.label}
      </p>

      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-code">
        <div
          className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
        <span>{isFault ? "P(Fault | E)" : "P(Mastery | E)"}</span>
        <span
          className={
            deltaPct > 0
              ? isFault
                ? "text-fault-ink"
                : "text-verified-ink"
              : deltaPct < 0
                ? isFault
                  ? "text-verified-ink"
                  : "text-fault-ink"
                : "text-ink-muted"
          }
        >
          {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`}
        </span>
      </div>

      <Handle
        type="source"
        position={isFault ? Position.Bottom : Position.Right}
        className="!h-2 !w-2 !border-line-strong !bg-canvas"
      />
      {!isFault && (
        <Handle
          id="fault-out"
          type="source"
          position={Position.Bottom}
          className="!h-2 !w-2 !border-fault !bg-canvas"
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
  reducedMotion,
}: {
  graphKey: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
  reducedMotion: boolean;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: reducedMotion ? 0 : 180 });
    });
    return () => cancelAnimationFrame(raf);
  }, [graphKey, fitView, reducedMotion]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      void fitView({ padding: 0.16, duration: 0 });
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
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const graphKey = useMemo(
    () => graph.nodes.map((n) => n.id).join("|"),
    [graph.nodes]
  );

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
          animated: isFaultEdge && !reducedMotion,
          style: isFaultEdge
            ? {
                stroke: "var(--color-fault)",
                strokeWidth: 1.75,
                strokeDasharray: "5 4",
              }
            : { stroke: "var(--color-brand)", strokeWidth: 1.5 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isFaultEdge ? "var(--color-fault)" : "var(--color-brand)",
          },
          label: isFaultEdge ? "fault-line" : "prereq",
          labelStyle: { fill: "var(--color-ink-muted)", fontSize: 12 },
          labelBgStyle: { fill: "var(--color-inset)", fillOpacity: 0.92 },
        };
      }),
    [graph.edges, reducedMotion]
  );

  const overallStyle = STATUS_STYLES[graph.overallMastery];

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Bayesian Misconception Graph (BKT-M)
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-muted">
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
        className="h-[340px] w-full overflow-hidden rounded-lg border border-line bg-code"
      >
        <ReactFlowProvider>
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.16 }}
            minZoom={0.55}
            maxZoom={1.35}
            onNodeClick={(_, node) => setSelectedId(node.id)}
          >
            <Background color="var(--color-line)" gap={24} size={1} />
            <Controls showInteractive={false} />
            <AutoFitController
              graphKey={graphKey}
              containerRef={containerRef}
              reducedMotion={reducedMotion}
            />
          </ReactFlow>
        </ReactFlowProvider>
      </div>

      {selectedNode && (
        <div className="mt-3 rounded-lg border border-line bg-inset p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-line-strong bg-surface px-2 py-0.5 font-mono text-xs font-semibold uppercase text-brand-ink">
                {selectedNode.kind === "misconception"
                  ? selectedNode.code ?? "FAULT"
                  : "CONCEPT"}
              </span>
              <span className="text-sm font-semibold text-ink">
                {selectedNode.label}
              </span>
            </div>
            <span className="font-mono text-xs text-ink-secondary">
              Prior {(selectedNode.prior * 100).toFixed(0)}% → Posterior{" "}
              <strong className="text-brand-ink">
                {(selectedNode.posterior * 100).toFixed(1)}%
              </strong>
            </span>
          </div>
          {selectedNode.cognitiveRoot && (
            <p className="mt-2 text-[13px] text-ink-muted">
              <span className="font-medium text-ink-secondary">Cognitive Root:</span>{" "}
              {selectedNode.cognitiveRoot}
            </p>
          )}
          <div className="mt-2 space-y-1">
            {selectedNode.evidenceTrail.map((step, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 font-mono text-xs text-ink-secondary"
              >
                <span className="text-brand-ink">#{idx + 1}</span>
                <span>{step}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
