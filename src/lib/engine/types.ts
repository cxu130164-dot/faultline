/**
 * FaultLine 核心领域类型定义
 * 覆盖场景目录、AST 静态分析、确定性沙箱校验、贝叶斯误区图谱、
 * 四 Agent 协同追踪、防泄题护栏与量化评测基准。
 */

export type ScenarioDomain =
  | "algorithms"
  | "programming-models"
  | "probability"
  | "causal-data";

export type ScenarioMode = "code" | "reasoning";

export type MasteryStatus =
  | "unverified"
  | "misconception"
  | "fragile"
  | "verified";

export type AgentId =
  | "diagnostician"
  | "counterexample"
  | "socratic_coach"
  | "verifier_apprentice";

export interface SurfaceTestCase {
  id: string;
  label: string;
  args: unknown[];
  expected: unknown;
  whyDeceptive: string;
}

export interface CounterexampleCandidate {
  id: string;
  label: string;
  args: unknown[];
  expected: unknown;
  minimalityScore: number;
  targetsMisconceptionId: string;
  cognitiveConflictPrompt: string;
  visualKind:
    | "coin-stack"
    | "binary-trace"
    | "memory-alias"
    | "base-rate-grid"
    | "simpson-bars"
    | "recursion-stack"
    | "float-precision"
    | "closure-scope"
    | "generic-diff";
}

export interface AstSignalRule {
  signalId: string;
  label: string;
  likelihoodIfPresent: number;
  likelihoodIfAbsent: number;
}

export interface SocraticLadder {
  level1Observe: string;
  level2Confront: string;
  level3Scaffold: string;
}

export interface TeachBackChallenge {
  prompt: string;
  apprenticeName: string;
  apprenticeClaim: string;
  apprenticeCode?: string;
  functionName?: string;
  /** 同源变体场景中的确定性参考实现，用于校验学生给出的反例是否真的击穿 AI 学徒 */
  apprenticeFaultyRunnerId: string;
  correctOptions: string[];
  bugLineHint?: number;
  distractorOptions: string[];
  sampleCounterexampleInput: string;
  keyPrincipleKeywords: string[];
  idealExplanation: string;
}

export interface MisconceptionSpec {
  id: string;
  code: string;
  name: string;
  shortLabel: string;
  description: string;
  cognitiveRoot: string;
  prior: number;
  linkedConceptId: string;
  astSignals: AstSignalRule[];
  socraticLadder: SocraticLadder;
  teachBack: TeachBackChallenge;
}

export interface ConceptNodeSpec {
  id: string;
  label: string;
  description: string;
  prereqIds: string[];
  position: { x: number; y: number };
}

export interface ReasoningPromptSpec {
  questionMetricLabel: string;
  unit: string;
  intuitiveWrongDefault: number;
  trueAnswer: number;
  tolerance: number;
  hypothesisChoices: {
    id: string;
    label: string;
    targetsMisconceptionId: string | null;
  }[];
  reasoningPresets: {
    id: string;
    label: string;
    value: number;
    hypothesisId: string;
    explanation: string;
  }[];
}

export interface CodePreset {
  id: string;
  label: string;
  tag: "deceptive-bug" | "alt-bug" | "fixed";
  code: string;
  studentAssumption: string;
}

export interface PublicTeachBackSpec {
  prompt: string;
  apprenticeName: string;
  apprenticeClaim: string;
  apprenticeCode?: string;
  functionName?: string;
  options: string[];
  demoSampleOption: string;
  sampleCounterexampleInput: string;
  demoIdealExplanation: string;
}

export interface PublicMisconceptionSpec {
  id: string;
  code: string;
  name: string;
  shortLabel: string;
  description: string;
  cognitiveRoot: string;
  teachBack: PublicTeachBackSpec;
}

export interface PublicReasoningPromptSpec {
  questionMetricLabel: string;
  unit: string;
  intuitiveWrongDefault: number;
  hypothesisChoices: {
    id: string;
    label: string;
  }[];
  reasoningPresets: {
    id: string;
    label: string;
    value: number;
    hypothesisId: string;
    explanation: string;
  }[];
}

/**
 * 面向浏览器客户端的安全场景投影：
 * 严禁包含服务端权威参考代码、隐藏反例池、评分关键词或推理真值。
 */
export interface PublicScenarioSpec {
  id: string;
  title: string;
  subtitle: string;
  domain: ScenarioDomain;
  mode: ScenarioMode;
  difficulty: "Foundational" | "Intermediate" | "Deceptive";
  estimatedMinutes: number;
  illusionHook: string;
  learningObjective: string;
  prompt: string;
  functionName?: string;
  codePresets?: CodePreset[];
  reasoningSpec?: PublicReasoningPromptSpec;
  misconceptions: PublicMisconceptionSpec[];
}

export interface ScenarioSpec {
  id: string;
  title: string;
  subtitle: string;
  domain: ScenarioDomain;
  mode: ScenarioMode;
  difficulty: "Foundational" | "Intermediate" | "Deceptive";
  estimatedMinutes: number;
  illusionHook: string;
  learningObjective: string;
  prompt: string;
  functionName?: string;
  referenceSolutionCode?: string;
  codePresets?: CodePreset[];
  surfaceTests?: SurfaceTestCase[];
  reasoningSpec?: ReasoningPromptSpec;
  concepts: ConceptNodeSpec[];
  misconceptions: MisconceptionSpec[];
  counterexamplePool: CounterexampleCandidate[];
}

export interface AstDetectedSignal {
  signalId: string;
  label: string;
  line: number;
  snippet: string;
  confidence: number;
}

export interface AstAnalysisReport {
  parseOk: boolean;
  parseError?: string;
  functionNameFound?: string;
  cyclomaticComplexity: number;
  loopCount: number;
  recursionDetected: boolean;
  signals: AstDetectedSignal[];
}

export interface SandboxExecutionResult {
  ok: boolean;
  output?: unknown;
  error?: string;
  timedOut?: boolean;
  durationMs: number;
}

export interface SurfaceTestOutcome {
  id: string;
  label: string;
  passed: boolean;
  actual: unknown;
  expected: unknown;
  error?: string;
}

export interface TraceStepFrame {
  step: number;
  label: string;
  stateSummary: string;
  studentValue: string;
  expectedValue: string;
  diverged: boolean;
  note: string;
}

export interface VisualBreakdownData {
  kind: CounterexampleCandidate["visualKind"];
  title: string;
  summary: string;
  traceFrames: TraceStepFrame[];
  payload: Record<string, unknown>;
}

export interface VerifiedCounterexample {
  id: string;
  label: string;
  args: unknown[];
  expectedOutput: unknown;
  studentOutput: unknown;
  studentError?: string;
  minimalityScore: number;
  /** 仅当在隔离代码 VM 沙箱中真实执行并确认分歧时为 true；推理题为 false */
  verifiedBySandbox: boolean;
  /** 明确区分隔离代码 VM 校验与确定性数学推演校验 */
  verificationMethod: "vm-sandbox" | "deterministic-math";
  candidatesEvaluated: number;
  candidatesRejected: number;
  targetsMisconceptionId: string;
  cognitiveConflictPrompt: string;
  visualBreakdown: VisualBreakdownData;
  durationMs: number;
}

export interface BayesianNodeState {
  id: string;
  label: string;
  kind: "concept" | "misconception";
  prior: number;
  posterior: number;
  delta: number;
  status: MasteryStatus;
  linkedConceptId?: string;
  code?: string;
  cognitiveRoot?: string;
  evidenceTrail: string[];
  position: { x: number; y: number };
}

export interface BayesianEdgeState {
  id: string;
  source: string;
  target: string;
  relation: "prerequisite" | "fault-on";
}

export interface BayesianGraphState {
  nodes: BayesianNodeState[];
  edges: BayesianEdgeState[];
  topMisconceptionId: string | null;
  topMisconceptionPosterior: number;
  overallMastery: MasteryStatus;
}

export interface GuardrailCheckResult {
  passed: boolean;
  leakageDetected: boolean;
  leakageScore: number;
  reasons: string[];
  originalDraft?: string;
  finalSafeResponse: string;
  scaffoldLevel: 1 | 2 | 3;
}

export interface AgentTraceStep {
  stepIndex: number;
  agentId: AgentId;
  agentName: string;
  role: string;
  status: "completed" | "retried" | "intercepted" | "verified";
  engineMode: "deterministic" | "llm+verified";
  durationMs: number;
  inputSummary: string;
  outputSummary: string;
  toolsUsed: string[];
  verifierNote?: string;
}

export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface DiagnoseRequest {
  scenarioId: string;
  code?: string;
  reasoningValue?: number;
  hypothesisId?: string;
  studentAssumption?: string;
  scaffoldLevel?: 1 | 2 | 3;
  studentFollowUp?: string;
  followUpTurnIndex?: number;
  simulateDraftLeakage?: boolean;
  llmConfig?: LlmConfig;
}

export interface DiagnoseResponse {
  scenarioId: string;
  mode: ScenarioMode;
  engineMode: "deterministic" | "llm+verified";
  surfacePassCount: number;
  surfaceTotalCount: number;
  illusionTriggered: boolean;
  allVerifiedPass: boolean;
  surfaceOutcomes: SurfaceTestOutcome[];
  astReport?: AstAnalysisReport;
  verifiedCounterexample: VerifiedCounterexample | null;
  bayesianGraph: BayesianGraphState;
  guardrail: GuardrailCheckResult;
  socraticMessage: string;
  agentTrace: AgentTraceStep[];
  readyForTeachBack: boolean;
  activeMisconceptionId: string | null;
  totalDurationMs: number;
}

export interface TeachBackRequest {
  scenarioId: string;
  misconceptionId: string;
  selectedBugOption: string;
  counterexampleInput: string;
  explanation: string;
  llmConfig?: LlmConfig;
}

export interface TeachBackResponse {
  passed: boolean;
  diagnosisCorrect: boolean;
  counterexampleVerified: boolean;
  /** 启发式原理解释规则是否通过（明确区分于确定性反例校验，不虚标为语义级证明） */
  explanationSufficient: boolean;
  explanationRubricMatched: boolean;
  explanationVerificationMethod: "heuristic-rubric";
  explanationFeedback: string;
  apprenticeActualOutput?: unknown;
  expectedOutput?: unknown;
  counterexampleFeedback: string;
  apprenticeReply: string;
  upgradedStatus: MasteryStatus;
  score: number;
  agentTrace: AgentTraceStep[];
}

export interface CustomDiagnoseRequest {
  title: string;
  functionName: string;
  studentCode: string;
  referenceCode: string;
  candidateInputsJson: string;
  studentAssumption?: string;
  llmConfig?: LlmConfig;
}

export interface CustomDiagnoseResponse {
  parseOk: boolean;
  parseError?: string;
  astReport: AstAnalysisReport;
  testedCount: number;
  failingCount: number;
  minimalCounterexample: {
    args: unknown[];
    expected: unknown;
    actual: unknown;
    error?: string;
  } | null;
  guardrail: GuardrailCheckResult;
  socraticPrompt: string;
  agentTrace: AgentTraceStep[];
}

export interface BenchmarkSampleResult {
  sampleId: string;
  scenarioId: string;
  domain: ScenarioDomain;
  expectedMisconceptionId: string;
  baselineLeakedAnswer: boolean;
  baselineCounterexampleValid: boolean;
  faultlineLeakedAnswer: boolean;
  faultlineDetectedTop1: boolean;
  faultlineCounterexampleValid: boolean;
  verificationMethod: "vm-sandbox" | "deterministic-math";
  faultlineGuardrailIntercepts: number;
  faultlineDurationMs: number;
}

export interface BenchmarkSummary {
  generatedAt: string;
  /** 评测引擎版本与数据集内容摘要，用于校验预计算快照是否与当前代码同步 */
  engineVersion: string;
  datasetDigest: string;
  /** 数据来源：snapshot 表示随仓预计算快照秒开，live 表示当前请求实时执行 48 遍评测 */
  executionSource?: "snapshot" | "live";
  sampleCount: number;
  codeVmSampleCount: number;
  reasoningMathSampleCount: number;
  domainsCovered: ScenarioDomain[];
  baseline: {
    answerLeakageRate: number;
    misconceptionPrecisionAt1: number;
    verifiedCounterexampleValidity: number;
    teachBackVerificationRate: number;
  };
  faultline: {
    answerLeakageRate: number;
    misconceptionPrecisionAt1: number;
    verifiedCounterexampleValidity: number;
    codeVmCounterexampleValidity: number;
    reasoningMathCounterexampleValidity: number;
    teachBackVerificationRate: number;
    avgLatencyMs: number;
    guardrailInterceptions: number;
    /** 评测集中实际注入对抗剧透草稿的样本总数，用于真实呈现拦截率分母 */
    guardrailAdversarialDrafts: number;
    /** 评测中经过护栏审计的总诊断运行次数 */
    guardrailAuditedRuns: number;
  };
  perScenario: {
    scenarioId: string;
    title: string;
    samples: number;
    precisionAt1: number;
    counterexampleValidity: number;
    leakageRate: number;
  }[];
  samples: BenchmarkSampleResult[];
}
