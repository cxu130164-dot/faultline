import { SCENARIO_ALLOWLIST } from "./allowlist";

export type FaultLineTab = "sandbox" | "custom" | "benchmark";

const VALID_TABS = new Set<FaultLineTab>(["sandbox", "custom", "benchmark"]);

export interface ParsedShareParams {
  tab: FaultLineTab;
  scenarioId?: string;
  presetId?: string;
}

/**
 * 严格按白名单解析分享链接查询参数（遵守 ARCHITECTURE_SPEC 2.3）：
 * 仅允许 curated scenarioId、presetId 与已知 tab，绝不接收任意可执行代码或凭证参数。
 */
export function parseShareParams(search: string): ParsedShareParams {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  const rawTab = params.get("tab") ?? "sandbox";
  const tab: FaultLineTab = VALID_TABS.has(rawTab as FaultLineTab)
    ? (rawTab as FaultLineTab)
    : "sandbox";

  const rawScenario = params.get("scenario");
  const entry = rawScenario
    ? SCENARIO_ALLOWLIST.find((item) => item.id === rawScenario)
    : undefined;
  if (!entry) {
    return { tab };
  }

  const rawPreset = params.get("preset");
  const validPresetId =
    rawPreset && entry.presetIds.includes(rawPreset) ? rawPreset : undefined;

  return {
    tab,
    scenarioId: entry.id,
    presetId: validPresetId,
  };
}

/**
 * 构建仅含白名单参数的纯净分享链接（严禁包含 BYOK Key 或任意代码载荷）
 */
export function buildShareUrl(
  origin: string,
  pathname: string,
  opts: {
    tab: FaultLineTab;
    scenarioId?: string;
    presetId?: string;
  }
): string {
  const url = new URL(pathname || "/", origin);
  if (opts.tab !== "sandbox") {
    url.searchParams.set("tab", opts.tab);
  }
  if (opts.tab === "sandbox" && opts.scenarioId) {
    const entry = SCENARIO_ALLOWLIST.find((s) => s.id === opts.scenarioId);
    if (entry) {
      url.searchParams.set("scenario", entry.id);
      if (opts.presetId && entry.presetIds.includes(opts.presetId)) {
        url.searchParams.set("preset", opts.presetId);
      }
    }
  }
  return url.toString();
}
