/**
 * 纯客户端安全场景与预设 ID 白名单（零代码实现、零隐藏反例、零真值）
 * 供 URL 分享参数解析与生成使用，避免将完整服务端场景目录打入浏览器 Bundle。
 */
export interface ScenarioAllowlistEntry {
  id: string;
  presetIds: readonly string[];
}

export const SCENARIO_ALLOWLIST: readonly ScenarioAllowlistEntry[] = [
  {
    id: "coin-change-greedy",
    presetIds: ["greedy-descending", "greedy-no-fallback", "dp-verified"],
  },
  {
    id: "binary-search-bounds",
    presetIds: ["bs-strict-lt", "bs-float-mid", "bs-fixed"],
  },
  {
    id: "shared-reference-matrix",
    presetIds: ["matrix-fill-alias", "matrix-fixed"],
  },
  {
    id: "recursion-fast-power",
    presetIds: ["pow-odd-drop", "pow-neg-recurse", "pow-fixed"],
  },
  {
    id: "base-rate-neglect",
    presetIds: ["preset-99", "preset-50", "preset-bayes"],
  },
  {
    id: "simpsons-paradox",
    presetIds: ["preset-agg", "preset-causal"],
  },
  {
    id: "float-equality",
    presetIds: ["float-strict-eq-bug", "float-reduce-bug", "float-epsilon-fix"],
  },
  {
    id: "closure-loop-capture",
    presetIds: ["closure-var-item-bug", "closure-var-index-bug", "closure-let-fix"],
  },
] as const;
