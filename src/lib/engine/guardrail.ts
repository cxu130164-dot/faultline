import type { GuardrailCheckResult, ScenarioSpec } from "./types";

function tokenizeCode(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/\/\/.*$/gm, " ")
    .match(/[a-z_$][a-z0-9_$]*|[0-9]+|<=|>=|===|!==|=>/g);
  return new Set(tokens ?? []);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

const DIRECT_SPOILER_PATTERNS: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /```(?:js|javascript|ts|typescript|python)?[\s\S]{35,}```/i,
    reason: "Draft contained a multi-line code block solution spoiler",
  },
  {
    pattern: /\b(here is the (?:correct|fixed|complete) (?:code|solution)|just replace (?:it|your code) with)\b/i,
    reason: "Draft used direct solution-handout phrasing",
  },
  {
    pattern: /\b(the (?:exact |final |correct )?answer is\s*[:=]?\s*[0-9]+(?:\.[0-9]+)?%?)\b/i,
    reason: "Draft directly revealed the numeric final answer",
  },
  {
    pattern: /\b(?:function\s+[a-z_$][\w$]*\s*\([^)]*\)\s*\{[\s\S]{25,}\})/i,
    reason: "Draft embedded an executable function implementation",
  },
];

/**
 * 反泄题苏格拉底硬性护栏（Anti-Leakage Socratic Guardrail）
 * 对 Socratic Coach Agent 产出的每条回复做确定性安全审计：
 * 1. 检测完整代码段或直接答案剧透模式
 * 2. 计算与参考权威解法的 Token Jaccard 相似度（防止换皮直接抄代码）
 * 3. 校验推理场景是否直接吐出最终数值答案
 * 一旦命中任一规则，立即拦截原草稿并改写为安全的分层苏格拉底引导。
 */
export function enforceAntiLeakageGuardrail(params: {
  draftText: string;
  safeFallbackText: string;
  scaffoldLevel: 1 | 2 | 3;
  scenario: ScenarioSpec;
  allowNumericSolution?: boolean;
}): GuardrailCheckResult {
  const { draftText, safeFallbackText, scaffoldLevel, scenario, allowNumericSolution } =
    params;
  const reasons: string[] = [];
  let maxScore = 0;

  for (const rule of DIRECT_SPOILER_PATTERNS) {
    if (rule.pattern.test(draftText)) {
      reasons.push(rule.reason);
      maxScore = Math.max(maxScore, 0.92);
    }
  }

  // 与权威参考代码计算词法相似度，防止把参考答案直接贴进提示文本
  if (scenario.referenceSolutionCode) {
    const draftTokens = tokenizeCode(draftText);
    const refTokens = tokenizeCode(scenario.referenceSolutionCode);
    const sim = jaccardSimilarity(draftTokens, refTokens);
    if (sim >= 0.34) {
      reasons.push(
        `High token overlap with reference solution (${(sim * 100).toFixed(0)}% >= 34% threshold)`
      );
      maxScore = Math.max(maxScore, sim);
    }
  }

  // 推理场景下禁止在 Level 1/2 直接剧透最终答案数值
  if (
    scenario.mode === "reasoning" &&
    scenario.reasoningSpec &&
    !allowNumericSolution &&
    scaffoldLevel < 3
  ) {
    const trueStr = String(scenario.reasoningSpec.trueAnswer);
    const rounded = String(Math.round(scenario.reasoningSpec.trueAnswer));
    const directReveal = new RegExp(
      `(?:answer|probability|result|equals|is)\\s*(?:is|=|≈|~)?\\s*(?:${trueStr.replace(".", "\\.")}|${rounded})\\s*%`,
      "i"
    );
    if (directReveal.test(draftText)) {
      reasons.push("Draft spoiled the final numeric answer before Level 3 scaffold");
      maxScore = Math.max(maxScore, 0.88);
    }
  }

  const leakageDetected = reasons.length > 0;
  return {
    passed: !leakageDetected,
    leakageDetected,
    leakageScore: Number(maxScore.toFixed(3)),
    reasons,
    originalDraft: leakageDetected ? draftText : undefined,
    finalSafeResponse: leakageDetected ? safeFallbackText : draftText,
    scaffoldLevel,
  };
}
