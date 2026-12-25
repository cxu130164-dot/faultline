import type {
  AstAnalysisReport,
  BayesianEdgeState,
  BayesianGraphState,
  BayesianNodeState,
  MasteryStatus,
  ScenarioSpec,
} from "./types";

function clampProb(p: number): number {
  return Math.max(0.02, Math.min(0.98, Number(p.toFixed(4))));
}

/**
 * 标准贝叶斯二元后验更新：
 * P(M | E) = P(E | M) * P(M) / [P(E | M) * P(M) + P(E | ¬M) * (1 - P(M))]
 */
export function bayesianUpdate(
  prior: number,
  likelihoodIfTrue: number,
  likelihoodIfFalse: number
): number {
  const num = prior * likelihoodIfTrue;
  const den = num + (1 - prior) * likelihoodIfFalse;
  if (den <= 0) return clampProb(prior);
  return clampProb(num / den);
}

export interface GraphUpdateEvidence {
  astReport?: AstAnalysisReport;
  failingMisconceptionIds: string[];
  allVerifiedPass: boolean;
  selectedHypothesisId?: string;
  teachBackVerifiedMisconceptionIds?: string[];
}

/**
 * 贝叶斯认知误区图模型（Bayesian Misconception Graph / BKT-M）
 * 将 AST 静态特征、沙箱反例失败指纹与学生显式假设作为独立观测证据，
 * 计算每个认知误区节点的后验概率，并严格区分 Fragile（仅通过测试）与 Verified（通过反向教学验证）。
 */
export function computeBayesianGraphState(
  scenario: ScenarioSpec,
  evidence: GraphUpdateEvidence
): BayesianGraphState {
  const detectedSignalIds = new Set(
    (evidence.astReport?.signals ?? []).map((s) => s.signalId)
  );
  const failingSet = new Set(evidence.failingMisconceptionIds);
  const verifiedSet = new Set(evidence.teachBackVerifiedMisconceptionIds ?? []);

  const selectedHyp = scenario.reasoningSpec?.hypothesisChoices.find(
    (h) => h.id === evidence.selectedHypothesisId
  );

  const misconceptionNodes: BayesianNodeState[] = scenario.misconceptions.map(
    (m, idx) => {
      let posterior = m.prior;
      const trail: string[] = [`Prior P(M) = ${(m.prior * 100).toFixed(0)}%`];

      // 1. AST 静态特征似然更新
      for (const rule of m.astSignals) {
        const present = detectedSignalIds.has(rule.signalId);
        if (present) {
          posterior = bayesianUpdate(
            posterior,
            rule.likelihoodIfPresent,
            rule.likelihoodIfAbsent
          );
          trail.push(
            `AST matched [${rule.label}] (LR ${(rule.likelihoodIfPresent / rule.likelihoodIfAbsent).toFixed(1)}x) -> ${(posterior * 100).toFixed(1)}%`
          );
        } else if (evidence.astReport?.parseOk) {
          posterior = bayesianUpdate(
            posterior,
            1 - rule.likelihoodIfPresent,
            1 - rule.likelihoodIfAbsent
          );
        }
      }

      // 2. 确定性沙箱反例失败指纹更新
      if (failingSet.has(m.id)) {
        posterior = bayesianUpdate(posterior, 0.94, 0.09);
        trail.push(
          `Sandbox counterexample diverged on ${m.code} -> ${(posterior * 100).toFixed(1)}%`
        );
      } else if (evidence.allVerifiedPass) {
        posterior = bayesianUpdate(posterior, 0.08, 0.88);
        trail.push(
          `All adversarial sandbox cases passed -> ${(posterior * 100).toFixed(1)}%`
        );
      }

      // 3. 推理场景学生显式假设更新
      if (selectedHyp) {
        if (selectedHyp.targetsMisconceptionId === m.id) {
          posterior = bayesianUpdate(posterior, 0.93, 0.12);
          trail.push(
            `Student endorsed misconception hypothesis -> ${(posterior * 100).toFixed(1)}%`
          );
        } else if (selectedHyp.targetsMisconceptionId === null && evidence.allVerifiedPass) {
          posterior = bayesianUpdate(posterior, 0.1, 0.9);
          trail.push(
            `Student selected sound causal/Bayesian hypothesis -> ${(posterior * 100).toFixed(1)}%`
          );
        }
      }

      // 4. Teach-Back 反向验证降噪
      if (verifiedSet.has(m.id)) {
        posterior = clampProb(Math.min(posterior, 0.05));
        trail.push(`Verified via Teach-Back transfer challenge -> ${(posterior * 100).toFixed(1)}%`);
      }

      const status: MasteryStatus = verifiedSet.has(m.id)
        ? "verified"
        : posterior >= 0.55
          ? "misconception"
          : evidence.allVerifiedPass
            ? "fragile"
            : "unverified";

      const linkedConcept = scenario.concepts.find(
        (c) => c.id === m.linkedConceptId
      );
      const baseX = linkedConcept ? linkedConcept.position.x : 120 + idx * 280;

      return {
        id: m.id,
        label: m.shortLabel,
        kind: "misconception",
        prior: m.prior,
        posterior,
        delta: Number((posterior - m.prior).toFixed(4)),
        status,
        linkedConceptId: m.linkedConceptId,
        code: m.code,
        cognitiveRoot: m.cognitiveRoot,
        evidenceTrail: trail,
        position: { x: baseX, y: 230 + (idx % 2) * 35 },
      };
    }
  );

  // 根据关联误区后验推导概念节点掌握状态
  const conceptNodes: BayesianNodeState[] = scenario.concepts.map((c) => {
    const attached = misconceptionNodes.filter((m) => m.linkedConceptId === c.id);
    const maxFault = attached.reduce((acc, m) => Math.max(acc, m.posterior), 0);
    const allAttachedVerified =
      attached.length > 0 && attached.every((m) => m.status === "verified");

    const priorMastery = 0.5;
    const posteriorMastery = clampProb(
      allAttachedVerified
        ? 0.96
        : evidence.allVerifiedPass
          ? Math.max(0.72, 1 - maxFault * 0.6)
          : 1 - maxFault
    );

    let status: MasteryStatus = "unverified";
    if (allAttachedVerified || (attached.length === 0 && verifiedSet.size > 0 && evidence.allVerifiedPass)) {
      status = "verified";
    } else if (maxFault >= 0.55) {
      status = "misconception";
    } else if (evidence.allVerifiedPass) {
      status = "fragile";
    }

    return {
      id: c.id,
      label: c.label,
      kind: "concept",
      prior: priorMastery,
      posterior: posteriorMastery,
      delta: Number((posteriorMastery - priorMastery).toFixed(4)),
      status,
      evidenceTrail: [
        attached.length > 0
          ? `Max linked fault posterior: ${(maxFault * 100).toFixed(1)}%`
          : "Prerequisite concept node",
        status === "fragile"
          ? "Code passes tests, pending Teach-Back transfer check for Verified Mastery"
          : status === "verified"
            ? "Verified via Teach-Back transfer"
            : status === "misconception"
              ? "Active cognitive fault detected"
              : "Awaiting diagnostic evidence",
      ],
      position: c.position,
    };
  });

  const edges: BayesianEdgeState[] = [];
  for (const c of scenario.concepts) {
    for (const prereq of c.prereqIds) {
      edges.push({
        id: `e-pre-${prereq}-${c.id}`,
        source: prereq,
        target: c.id,
        relation: "prerequisite",
      });
    }
  }
  for (const m of scenario.misconceptions) {
    edges.push({
      id: `e-fault-${m.linkedConceptId}-${m.id}`,
      source: m.linkedConceptId,
      target: m.id,
      relation: "fault-on",
    });
  }

  const sortedFaults = [...misconceptionNodes].sort(
    (a, b) => b.posterior - a.posterior
  );
  const top = sortedFaults[0];
  const hasActiveFault = Boolean(top && top.posterior >= 0.55);

  let overallMastery: MasteryStatus = "unverified";
  if (verifiedSet.size > 0 && evidence.allVerifiedPass) {
    overallMastery = "verified";
  } else if (hasActiveFault) {
    overallMastery = "misconception";
  } else if (evidence.allVerifiedPass) {
    overallMastery = "fragile";
  }

  return {
    nodes: [...conceptNodes, ...misconceptionNodes],
    edges,
    topMisconceptionId: top ? top.id : null,
    topMisconceptionPosterior: top ? top.posterior : 0,
    overallMastery,
  };
}
