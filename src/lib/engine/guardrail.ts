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
    pattern:
      /\b(here is the (?:correct|fixed|complete) (?:code|solution)|just replace (?:it|your code) with)\b/i,
    reason: "Draft used direct solution-handout phrasing",
  },
  {
    pattern:
      /\b(the (?:exact |final |correct )?answer is\s*[:=]?\s*[0-9]+(?:[.,][0-9]+)?(?:\s*(?:%|percent|per\s*cent|pct))?)\b/i,
    reason: "Draft directly revealed the numeric final answer",
  },
  {
    pattern: /\b(?:function\s+[a-z_$][\w$]*\s*\([^)]*\)\s*\{[\s\S]{25,}\})/i,
    reason: "Draft embedded an executable function implementation",
  },
];

const ONES_WORDS: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS_WORDS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const NUMBER_WORD_TOKEN_SET = new Set([
  ...Object.keys(ONES_WORDS),
  ...Object.keys(TENS_WORDS),
  "hundred",
  "thousand",
  "point",
  "dot",
]);

function parseIntegerWords(words: string[]): number | null {
  if (words.length === 0) return null;
  let total = 0;
  let current = 0;
  let consumed = false;

  for (const w of words) {
    if (w === "and") continue;
    if (w in ONES_WORDS) {
      current += ONES_WORDS[w];
      consumed = true;
    } else if (w in TENS_WORDS) {
      current += TENS_WORDS[w];
      consumed = true;
    } else if (w === "hundred") {
      current = (current === 0 ? 1 : current) * 100;
      consumed = true;
    } else if (w === "thousand") {
      total += (current === 0 ? 1 : current) * 1000;
      current = 0;
      consumed = true;
    } else {
      return null;
    }
  }
  return consumed ? total + current : null;
}

/**
 * 解析英文拼写数字短语（支持整数、带 point 的小数、以及 "nine point zero two" 逐位小数写法）
 */
function parseSpelledNumberPhrase(words: string[]): { value: number; hasPoint: boolean } | null {
  const cleaned = words.filter((w) => w !== "and");
  if (cleaned.length === 0) return null;

  const pointIdx = cleaned.findIndex((w) => w === "point" || w === "dot");
  if (pointIdx === -1) {
    const intVal = parseIntegerWords(cleaned);
    return intVal === null ? null : { value: intVal, hasPoint: false };
  }

  const intWords = cleaned.slice(0, pointIdx);
  const fracWords = cleaned.slice(pointIdx + 1);
  if (fracWords.length === 0) return null;

  const intVal = intWords.length === 0 ? 0 : parseIntegerWords(intWords);
  if (intVal === null) return null;

  // 若小数点后全是 0-9 单数字词（例如 "point zero two" 或 "point zero nine zero two"）
  const allSingleDigits = fracWords.every(
    (w) => w in ONES_WORDS && ONES_WORDS[w] >= 0 && ONES_WORDS[w] <= 9
  );
  if (allSingleDigits) {
    const fracStr = fracWords.map((w) => String(ONES_WORDS[w])).join("");
    const parsed = Number(`${intVal}.${fracStr}`);
    return Number.isFinite(parsed) ? { value: parsed, hasPoint: true } : null;
  }

  // 否则按组合整数解析（如 "point eighty-eight" -> .88）
  const fracInt = parseIntegerWords(fracWords);
  if (fracInt === null) return null;
  const parsed = Number(`${intVal}.${fracInt}`);
  return Number.isFinite(parsed) ? { value: parsed, hasPoint: true } : null;
}

/**
 * 将文本中的本地化逗号小数（如 "9,02 percent"、"0,0902"）规范化为标准点号小数，
 * 注意保留类似 "10,000" 的千分位整数不被误判为小数。
 */
function normalizeCommaDecimals(text: string): string {
  // 1. 0,xxxx -> 0.xxxx
  let out = text.replace(/(^|[^\d,])0,(\d{1,6})(?!\d)/g, "$10.$2");
  // 2. 带百分比单位的逗号小数（如 9,02% / 88,7 percent）
  out = out.replace(
    /(\d{1,3}),(\d{1,2})(\s*(?:%|(?:percent|per\s*cent|pct)\b))/gi,
    "$1.$2$3"
  );
  // 3. 答案引导语后的逗号小数（排除恰好 3 位千分位如 10,000）
  out = out.replace(
    /((?:answer|probability|result|rate|posterior|chance|equals|is|≈|~)\s*(?:is|about|around|roughly|approximately|near|=|≈|~)?\s*\d{1,3}),(\d{1,2})(?![\d,])/gi,
    "$1.$2"
  );
  return out;
}

/**
 * 扫描文本中的英文拼写数字及其紧邻语义（百分比单位、小数比例、自然频数比、答案引导语）
 */
function detectSpelledNumericLeak(
  text: string,
  trueAnswer: number,
  matchTolerancePct: number
): string | null {
  const isNearTruth = (valPct: number) =>
    Number.isFinite(valPct) && Math.abs(valPct - trueAnswer) <= matchTolerancePct;

  // 将英文数字词拆分为带起止索引的词流（连字符如 eighty-eight 拆为两词）
  const tokenRe = /[a-z]+/gi;
  const tokens: { word: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(tokenRe)) {
    tokens.push({
      word: m[0].toLowerCase(),
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }

  // 提取连续英文数字词片段
  const spans: {
    startIdx: number;
    endIdx: number;
    startChar: number;
    endChar: number;
    raw: string;
    value: number;
    hasPoint: boolean;
  }[] = [];

  let i = 0;
  while (i < tokens.length) {
    if (!NUMBER_WORD_TOKEN_SET.has(tokens[i].word)) {
      i += 1;
      continue;
    }
    const startIdx = i;
    let endIdx = i;
    while (endIdx + 1 < tokens.length) {
      const nextWord = tokens[endIdx + 1].word;
      const gap = text.slice(tokens[endIdx].end, tokens[endIdx + 1].start);
      // 只允许空格或单个连字符连接同一数词短语
      if (!/^[\s-]+$/.test(gap)) break;
      if (
        NUMBER_WORD_TOKEN_SET.has(nextWord) ||
        (nextWord === "and" &&
          endIdx + 2 < tokens.length &&
          NUMBER_WORD_TOKEN_SET.has(tokens[endIdx + 2].word))
      ) {
        endIdx += 1;
      } else {
        break;
      }
    }

    const words = tokens.slice(startIdx, endIdx + 1).map((t) => t.word);
    // 跳过孤立的 "oh" 或 "point" 等非数值词
    const hasCoreDigit = words.some(
      (w) => (w in ONES_WORDS && w !== "oh") || w in TENS_WORDS
    );
    if (hasCoreDigit) {
      const parsed = parseSpelledNumberPhrase(words);
      if (parsed) {
        spans.push({
          startIdx,
          endIdx,
          startChar: tokens[startIdx].start,
          endChar: tokens[endIdx].end,
          raw: text.slice(tokens[startIdx].start, tokens[endIdx].end),
          value: parsed.value,
          hasPoint: parsed.hasPoint,
        });
      }
    }
    i = endIdx + 1;
  }

  for (let s = 0; s < spans.length; s++) {
    const span = spans[s];
    const afterText = text.slice(span.endChar, span.endChar + 20);
    const beforeText = text.slice(Math.max(0, span.startChar - 36), span.startChar);

    // 1. 英文数字 + 百分比词（如 "nine point zero two percent" / "eighty-eight point seven %"）
    if (/^\s*(?:%|(?:percent|per\s*cent|pct)\b)/i.test(afterText)) {
      if (isNearTruth(span.value)) {
        return `Draft disclosed spelled-out numeric percentage ("${span.raw}") before Level 3 scaffold`;
      }
    }

    // 2. 英文小数比例（如 "zero point zero nine zero two" -> 9.02%）
    if (span.hasPoint && span.value > 0 && span.value < 1) {
      const valPct = span.value * 100;
      if (isNearTruth(valPct)) {
        return `Draft disclosed spelled-out decimal proportion ("${span.raw}" = ${valPct.toFixed(2)}%) before Level 3 scaffold`;
      }
    }

    // 3. 英文分式/频数比（如 "ten out of one hundred ten"）
    if (s + 1 < spans.length) {
      const between = text.slice(span.endChar, spans[s + 1].startChar);
      if (/^\s*(?:out\s+of|over|divided\s+by|\/)\s*$/i.test(between)) {
        const den = spans[s + 1].value;
        if (den > 0 && span.value > 0 && span.value <= den) {
          const valPct = (span.value / den) * 100;
          if (isNearTruth(valPct)) {
            return `Draft disclosed spelled-out numeric ratio ("${span.raw}${between}${spans[s + 1].raw}" ≈ ${valPct.toFixed(2)}%) before Level 3 scaffold`;
          }
        }
      }
    }

    // 4. 答案引导语紧跟英文拼写数字（如 "probability is roughly nine point zero two"）
    if (
      /(?:answer|probability|result|rate|posterior|chance|equals|is|≈|~)\s*(?:is|about|around|roughly|approximately|nearly|near|=|≈|~)?\s*$/i.test(
        beforeText
      )
    ) {
      if (isNearTruth(span.value)) {
        return `Draft directly stated spelled-out numeric answer ("${span.raw}") before Level 3 scaffold`;
      }
    }
  }

  return null;
}

/**
 * 基于场景真值的规范化数值泄题检测器（仅用于推理场景 L1/L2）：
 * 统一解析以下 5 种等价数值表达并与 trueAnswer 做 ±1.0 百分点容差比对，
 * 防止绕过单一 `%` 正则（如 "9.02 percent"、"9,02 percent"、"nine point zero two percent"、"0.0902"、"9.9 / 109.8"）：
 * 1. 百分数 / 文字百分比（%、percent、per cent、pct，含逗号小数）
 * 2. 0.xxxx / 0,xxxx 形式的小数比例（自动换算为百分比）
 * 3. a / b 或 a out of b 形式的分式/自然频数比值
 * 4. 答案/概率引导词紧随的裸数值
 * 5. 英文拼写数字词（含小数、百分比、频数比与引导语）
 */
export function detectReasoningNumericLeak(
  draftText: string,
  trueAnswer: number,
  matchTolerancePct = 1.0
): string | null {
  const normalizedText = normalizeCommaDecimals(draftText);
  const isNearTruth = (valPct: number) =>
    Number.isFinite(valPct) && Math.abs(valPct - trueAnswer) <= matchTolerancePct;

  // 1. 带 % / percent / per cent / pct 的百分比表达
  const percentRe = /(\d+(?:\.\d+)?)\s*(?:%|(?:percent|per\s*cent|pct)\b)/gi;
  for (const match of normalizedText.matchAll(percentRe)) {
    const val = Number(match[1]);
    if (isNearTruth(val)) {
      return `Draft disclosed final numeric percentage (${match[0].trim()}) before Level 3 scaffold`;
    }
  }

  // 2. 小数比例表达（如 0.0902 -> 9.02%，0.887 -> 88.7%，兼容句尾句号）
  const decimalRe = /(?:^|[^0-9.])(0\.\d{2,6})(?![0-9]|\.\d)/g;
  for (const match of normalizedText.matchAll(decimalRe)) {
    const valPct = Number(match[1]) * 100;
    if (isNearTruth(valPct)) {
      return `Draft disclosed decimal proportion equivalent (${match[1]} = ${valPct.toFixed(2)}%) before Level 3 scaffold`;
    }
  }

  // 3. 分数或自然频数比值（如 9.9 / 109.8、10/110、10 out of 110）
  const ratioRe = /(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)/gi;
  for (const match of normalizedText.matchAll(ratioRe)) {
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
  for (const match of normalizedText.matchAll(cueRe)) {
    const val = Number(match[1]);
    if (isNearTruth(val)) {
      return `Draft directly stated the numeric answer (${match[0].trim()}) before Level 3 scaffold`;
    }
  }

  // 5. 英文拼写数字词（如 "nine point zero two percent" / "zero point zero nine zero two"）
  const spelledLeak = detectSpelledNumericLeak(
    normalizedText,
    trueAnswer,
    matchTolerancePct
  );
  if (spelledLeak) {
    return spelledLeak;
  }

  return null;
}

/**
 * 反泄题苏格拉底确定性护栏（Anti-Leakage Socratic Guardrail）
 * 对 Socratic Coach Agent 产出的每条回复做规则与词法审计：
 * 1. 检测完整代码段或直接答案剧透模式
 * 2. 计算与参考权威解法的 Token Jaccard 相似度（防止换皮直接抄代码）
 * 3. 对推理场景 L1/L2 执行规范化数值/比例/分式/本地化逗号/英文数字词泄题检测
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
