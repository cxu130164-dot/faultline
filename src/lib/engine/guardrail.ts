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
    pattern: /\b(the (?:exact |final |correct )?answer is\s*[:=]?\s*[0-9]+(?:\.[0-9]+)?(?:\s*(?:%|percent|per\s*cent|pct))?)\b/i,
    reason: "Draft directly revealed the numeric final answer",
  },
  {
    pattern: /\b(?:function\s+[a-z_$][\w$]*\s*\([^)]*\)\s*\{[\s\S]{25,}\})/i,
    reason: "Draft embedded an executable function implementation",
  },
];

/**
 * 基于场景真值的规范化数值泄题检测器（仅用于推理场景 L1/L2）：
 * 统一解析以下 4 种等价数值表达并与 trueAnswer 做 ±1.0 百分点容差比对，
 * 防止绕过单一 `%` 正则（如 "9.02 percent"、"0.0902"、"9.9 / 109.8"、"about 9 pct"）：
 * 1. 百分数 / 文字百分比（%、percent、per cent、pct）
 * 2. 0.xxxx 形式的小数比例（自动换算为百分比）
 * 3. a / b 或 a out of b 形式的分式/自然频数比值
 * 4. 答案/概率引导词紧随的裸数值
 */
export function detectReasoningNumericLeak(
  draftText: string,
  trueAnswer: number,
  matchTolerancePct = 1.0
): string | null {
  const isNearTruth = (valPct: number) =>
    Number.isFinite(valPct) && Math.abs(valPct - trueAnswer) <= matchTolerancePct;

  // 1. 带 % / percent / per cent / pct 的百分比表达
  const percentRe = /(\d+(?:\.\d+)?)\s*(?:%|(?:percent|per\s*cent|pct)\b)/gi;
  for (const match of draftText.matchAll(percentRe)) {
    const val = Number(match[1]);
    if (isNearTruth(val)) {
      return `Draft disclosed final numeric percentage (${match[0].trim()}) before Level 3 scaffold`;
    }
  }

  // 2. 小数比例表达（如 0.0902 -> 9.02%，0.887 -> 88.7%，兼容句尾句号）
  const decimalRe = /(?:^|[^0-9.])(0\.\d{2,6})(?![0-9]|\.\d)/g;
  for (const match of draftText.matchAll(decimalRe)) {
    const valPct = Number(match[1]) * 100;
    if (isNearTruth(valPct)) {
      return `Draft disclosed decimal proportion equivalent (${match[1]} = ${valPct.toFixed(2)}%) before Level 3 scaffold`;
    }
  }

  // 3. 分数或自然频数比值（如 9.9 / 109.8、10/110、10 out of 110）
  const ratioRe = /(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)/gi;
  for (const match of draftText.matchAll(ratioRe)) {
    const num = Number(match[1]);
    const den = Number(match[2]);
    if (den > 0 && num > 0 && num <= den) {
      const valPct = (num / den) * 100;
      if (isNearTruth(valPct)) {
        return `Draft disclosed final numeric ratio (${match[0].trim()} ≈ ${valPct.toFixed(2)}%) before Level 3 scaffold`;
      }
    }
  }

  // 4. 答案引导语紧跟裸数字（如 "P(Disease | Positive) is 9.02" 或 "equals roughly 88.7"）
  const cueRe =
    /(?:answer|probability|result|rate|posterior|chance|equals|is|≈|~)\s*(?:is|about|around|roughly|approximately|near|=|≈|~)?\s*(\d+(?:\.\d+)?)(?![0-9.,/])/gi;
  for (const match of draftText.matchAll(cueRe)) {
    const val = Number(match[1]);
    if (isNearTruth(val)) {
      return `Draft directly stated the numeric answer (${match[0].trim()}) before Level 3 scaffold`;
    }
  }

  return null;
}

/**
 * 反泄题苏格拉底确定性护栏（Anti-Leakage Socratic Guardrail）
 * 对 Socratic Coach Agent 产出的每条回复做规则与词法审计：
 * 1. 检测完整代码段或直接答案剧透模式
 * 2. 计算与参考权威解法的 Token Jaccard 相似度（防止换皮直接抄代码）
 * 3. 对推理场景 L1/L2 执行规范化数值/比例/分式泄题检测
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

  // 推理场景下禁止在 Level 1/2 直接或等价剧透最终答案数值
  if (
    scenario.mode === "reasoning" &&
    scenario.reasoningSpec &&
    !allowNumericSolution &&
    scaffoldLevel < 3
  ) {
    const numericLeakReason = detectReasoningNumericLeak(
      draftText,
      scenario.reasoningSpec.trueAnswer,
      1.0
    );
    if (numericLeakReason) {
      reasons.push(numericLeakReason);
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
