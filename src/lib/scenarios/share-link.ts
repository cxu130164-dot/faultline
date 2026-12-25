import { SCENARIO_CATALOG, getScenarioById } from "./catalog";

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
  const scenario = rawScenario ? getScenarioById(rawScenario) : undefined;
  if (!scenario) {
    return { tab };
  }

  const rawPreset = params.get("preset");
  let validPresetId: string | undefined;
  if (rawPreset) {
    if (
      scenario.mode === "code" &&
      scenario.codePresets?.some((p) => p.id === rawPreset)
    ) {
      validPresetId = rawPreset;
    } else if (
      scenario.mode === "reasoning" &&
      scenario.reasoningSpec?.reasoningPresets.some((p) => p.id === rawPreset)
    ) {
      validPresetId = rawPreset;
    }
  }

  return {
    tab,
    scenarioId: scenario.id,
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
    const exists = SCENARIO_CATALOG.some((s) => s.id === opts.scenarioId);
    if (exists) {
      url.searchParams.set("scenario", opts.scenarioId);
      if (opts.presetId) {
        url.searchParams.set("preset", opts.presetId);
      }
    }
  }
  return url.toString();
}
