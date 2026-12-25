import type { PublicScenarioSpec, ScenarioSpec } from "@/lib/engine/types";
import { SCENARIO_CATALOG } from "./catalog";

/**
 * 将服务端完整 ScenarioSpec 投影为面向浏览器的最小安全结构：
 * 剥离 referenceSolutionCode、surfaceTests、counterexamplePool、reasoningSpec.trueAnswer、
 * AST 评分规则、Socratic 内部脚手架文本与评分关键词。
 */
export function toPublicScenario(scenario: ScenarioSpec): PublicScenarioSpec {
  return {
    id: scenario.id,
    title: scenario.title,
    subtitle: scenario.subtitle,
    domain: scenario.domain,
    mode: scenario.mode,
    difficulty: scenario.difficulty,
    estimatedMinutes: scenario.estimatedMinutes,
    illusionHook: scenario.illusionHook,
    learningObjective: scenario.learningObjective,
    prompt: scenario.prompt,
    functionName: scenario.functionName,
    codePresets: scenario.codePresets,
    reasoningSpec: scenario.reasoningSpec
      ? {
          questionMetricLabel: scenario.reasoningSpec.questionMetricLabel,
          unit: scenario.reasoningSpec.unit,
          intuitiveWrongDefault: scenario.reasoningSpec.intuitiveWrongDefault,
          hypothesisChoices: scenario.reasoningSpec.hypothesisChoices.map((h) => ({
            id: h.id,
            label: h.label,
          })),
          reasoningPresets: scenario.reasoningSpec.reasoningPresets,
        }
      : undefined,
    misconceptions: scenario.misconceptions.map((m) => {
      const mergedOptions = [
        ...m.teachBack.correctOptions,
        ...m.teachBack.distractorOptions,
      ].sort((a, b) => a.length - b.length);
      return {
        id: m.id,
        code: m.code,
        name: m.name,
        shortLabel: m.shortLabel,
        description: m.description,
        cognitiveRoot: m.cognitiveRoot,
        teachBack: {
          prompt: m.teachBack.prompt,
          apprenticeName: m.teachBack.apprenticeName,
          apprenticeClaim: m.teachBack.apprenticeClaim,
          apprenticeCode: m.teachBack.apprenticeCode,
          functionName: m.teachBack.functionName,
          options: mergedOptions,
          demoSampleOption: m.teachBack.correctOptions[0] ?? "",
          sampleCounterexampleInput: m.teachBack.sampleCounterexampleInput,
          demoIdealExplanation: m.teachBack.idealExplanation,
        },
      };
    }),
  };
}

/**
 * 仅在服务端 Server Component 中调用，获取供客户端渲染的安全场景列表
 */
export function getPublicScenarioCatalog(): PublicScenarioSpec[] {
  return SCENARIO_CATALOG.map(toPublicScenario);
}
