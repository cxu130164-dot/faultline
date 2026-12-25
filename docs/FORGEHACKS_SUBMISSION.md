# ForgeHacks December 2026 — Devpost Submission Copy

- **Track**: `AI + Education`
- **Eligible Additional Prizes**: Overall Prizes, `The Vixentio Prize` (Multi-Agent Orchestration), `Best Prelint Catch`
- **Live Demo**: https://faultline-f9pt.netlify.app/
- **Public Repository**: https://github.com/cxu130164-dot/faultline
- **Best Prelint Catch Proof**: PR #2 (https://github.com/cxu130164-dot/faultline/pull/2) · Public X Post (https://x.com/ziyoukl0g/status/2136423305846681870)
- **Demo Video (2:38, <= 3 min)**: https://youtu.be/hVoYMr0ZE7k

---

## 1. Problem Statement & Target Users

Undergraduate STEM learners, self-taught programmers, and high-school CS/math students increasingly rely on general-purpose AI chatbots to debug homework and study concepts. While convenient, standard LLM tutors systematically amplify the **Right-Answer Illusion** (Illusion of Competence): they hand out corrected code or final numbers, helping students pass superficial sample tests while leaving core conceptual bugs — such as greedy overgeneralization, binary search loop-invariant errors, memory reference aliasing, base-rate neglect, and Simpson's paradox — completely undetected.

Learners and educators do not need another AI answer generator; they need a diagnostic learning environment that **exposes hidden mental-model bugs through irrefutable evidence and verifies genuine understanding**.

## 2. Technical Approach & How We Used AI (Zero Thin Wrappers)

**FaultLine** is not a chat wrapper around a single prompt. It pairs a **4-agent orchestration pipeline** with **deterministic formal verification engines** written in TypeScript:

1. **Diagnostician Agent + Real `acorn` AST Analyzer**: Parses student JavaScript into an ESTree AST to extract exact line-level misconception signatures (e.g., descending sort + irreversible remainder loop, closed `length - 1` paired with strict `left < right`, unfloored `(left + right) / 2`, nested `.fill()` reference aliasing, missing recursion parity/negative guards) and runs surface tests inside an isolated `node:vm` sandbox.
2. **Adversarial Counterexample Agent + Differential VM Sandbox Verifier**: Evaluates candidate inputs against a hidden reference oracle inside a 120 ms timeout-protected sandbox (with host globals stripped). Non-diverging or hallucinated inputs are automatically rejected, and surviving inputs are ranked by minimality to produce the **smallest verified counterexample** plus custom visual breakdowns (coin stacks, `L/M/R` pointer traces, heap alias grids, 10,000-person natural-frequency cohorts, and Simpson's subgroup bars).
3. **Bayesian Misconception Graph (`BKT-M`)**: Updates explicit prior-to-posterior probabilities `P(Misconception | AST, Sandbox, Hypothesis)` across an interactive React Flow prerequisite DAG, strictly separating **Fragile Mastery** (passing tests) from **Verified Mastery**.
4. **Socratic Coach Agent + Anti-Leakage Guardrail & Apprentice Verifier Agent**: Generates 3-level scaffolded questions (optionally augmented by any OpenAI-compatible LLM via BYOK). Every draft is deterministically audited via spoiler regexes and token-level Jaccard similarity against the reference solution; leaky drafts are blocked and rewritten in real time (inspectable via the **Test Anti-Leakage Guardrail** toggle and **Live Multi-Agent Orchestration Inspector**).
5. **Stage 3 Teach-Back Verification**: To upgrade from Fragile to Verified Mastery, learners must diagnose an AI apprentice carrying an analogous misconception and submit a counterexample that breaks the apprentice's code inside the live sandbox.

### Multi-Agent Coordination (Vixentio Prize)

FaultLine coordinates four distinct agents with closed-loop verification handoffs (`Counterexample Agent <-> Sandbox Verifier` and `Socratic Coach <-> Anti-Leakage Guardrail`), streaming every step's tool calls, latency, rejection count, and verdict live in the UI's Multi-Agent Inspector.

## 3. How the Solution Creates Real-World Impact

- **Quantifiable Reliability (48-Sample Deterministic + 16-Sample Live LLM Audit)**:
  - Across **48 cross-disciplinary student misconception samples** (`npm run eval`, v2.1.0, digest `c5674458f7f9298e`), FaultLine reduces answer leakage from **81.3% to 0.0%**, achieves **100% deterministic counterexample validity** (36/36 Code VM + 12/12 Math Verifier vs 50% unverified code baseline), blocks **17/17 injected spoiler drafts** across 48 audited runs, and reaches **100% Top-1 misconception localization** at **4.86 ms average local latency**.
  - In a **live model comparison (`deepseek-v4.1-flash-1214`, `npm run eval:live`, 16 samples across all 8 scenarios, saved in `live-eval-report.json`)**, the raw tutor leaked answers on **100% (16/16)** of prompts (12/12 full code solutions + 4/4 exact probabilities/rates including decimal `0.0902`), whereas the exact same model orchestrated inside FaultLine achieved **0.0% leakage (0/16)** with **100% Precision@1** and **100% verified counterexamples**.
- **Interactive Step-by-Step Debugging & Educator Export**: Every minimal counterexample ships with an interactive **Step-by-Step Counterexample Trace** (play/step/jump-to-divergence) and one-click **Markdown & JSON Learning Diagnostic Report** export for classroom review.
- **Zero-Barrier Classroom Adoption**: Runs immediately in the browser without requiring student API keys or account signup, includes a **Custom Code Lab** for instructors to drop in arbitrary JavaScript problems, and supports optional BYOK LLM enhancement (plus `npm run eval:live` comparative auditing).

## 4. What Was Built During the Hackathon

100% of FaultLine — including the `acorn` AST analyzer, zero-host-reference isolated `node:vm` differential sandbox, DNS-pinned SSRF-hardened LLM client, deterministic probability/causal math verifiers, Bayesian Misconception Graph engine, multi-format + spelled-number Anti-Leakage Guardrail, 4-agent orchestrator, multi-turn Socratic follow-up dialogue, allowlisted classroom share links, step-by-step counterexample trace stepper, Markdown/JSON report export, 8 cross-disciplinary scenarios, Custom Code Lab, 3-step segmented carbon dark workbench with bundled Inter & JetBrains Mono fonts, 34-test Vitest suite, 48-sample digest-verified benchmark harness, and 16-sample live `deepseek-v4.1-flash-1214` comparative audit — was created from scratch during the ForgeHacks December 2026 window (December 25–27, 2026).

---

## 3-Minute Demo Video Shot List (Target: 2:40)

- **0:00 – 0:25 (Hook)**: Show the Right-Answer Illusion — Greedy Coin Change passes 3/3 U.S. coin tests, yet hides a fundamental algorithmic flaw.
- **0:25 – 0:55 (Diagnose & Confront)**: Click **Diagnose Mental Model** -> highlight `RIGHT-ANSWER ILLUSION EXPOSED`, visual `[1, 3, 4], 6` coin stack counterexample, and live Bayesian Graph posterior jump.
- **0:55 – 1:25 (Multi-Agent & Anti-Leakage Guardrail)**: Toggle **Test Anti-Leakage Guardrail**, re-run -> show the red **Intercepted Spoiler Draft** card and expand the **4-Agent Orchestration Inspector** (Vixentio highlight).
- **1:25 – 1:55 (Stage 3 Teach-Back -> Verified Mastery)**: Switch to Fixed DP preset (status becomes `Fragile Mastery`), then break Apprentice Kai's code with `[[1, 3, 4], 6]` in Stage 3 -> watch mastery upgrade to `Verified Mastery`.
- **1:55 – 2:20 (Cross-Disciplinary + Custom Lab)**: Briefly click **Medical Test Base-Rate Paradox** (10,000-person cohort visual) and **Custom Code Lab** (Kadane all-negative trap).
- **2:20 – 2:40 (Reproducible Evaluation)**: Open **Evaluation (48 Samples)** tab showing `0%` leakage, `100%` counterexample validity, `100%` Precision@1, `17/17` blocked spoilers, and close with GitHub + live URL (full narration script in `docs/DEMO_SCRIPT.md`).
