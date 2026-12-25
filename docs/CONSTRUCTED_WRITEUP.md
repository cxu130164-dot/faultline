# ConstructEd 2026 — Project Write-Up: FaultLine

> **Theme Alignment**: *Build beyond the right answer to construct a new educational future.*  
> **Suggested Track Pathways**: `App/Software Development` + `Machine Learning/AI Workflow` (`Understand and Diagnose` & `Explain and Explore`)  
> **Live Prototype**: https://faultline-f9pt.netlify.app/  
> **Demo Video (2:38)**: https://youtu.be/hVoYMr0ZE7k  
> **Public Repository**: https://github.com/cxu130164-dot/faultline

---

## 1. Educational Problem: The Right-Answer Illusion (30% Judging Focus)

In the generative AI era, obtaining a **correct final answer** has become practically free — yet **genuine conceptual understanding** has grown harder to diagnose and cultivate. Research in learning sciences consistently warns of the **Illusion of Competence** (Bjork & Bjork) and **superficial pattern-matching**:

1. **Test-Case Blindness in STEM**: A student writes a greedy coin-change algorithm and passes every standard U.S. currency test (`[1, 5, 10, 25]`). A student writes `while (left < right)` in binary search and passes interior array queries. A student allocates a 2D DP grid with `Array(r).fill(Array(c).fill(0))` and passes single-row checks. Automated graders output a reassuring green checkmark even though the learner's mental model is broken.
2. **Solution-Spoiling AI Tutors**: When learners do get stuck and ask general-purpose chatbots, over 80% of standard single-prompt responses immediately leak corrected code or final numeric answers. Students copy the fix without experiencing the productive **cognitive conflict** (Piaget) required to revise their underlying schema.
3. **Cross-Disciplinary Transfer Gaps**: The exact same illusion plagues quantitative reasoning outside coding. Over 80% of educated adults intuitively estimate ~99% when a 99%-accurate medical test flags positive on a 0.1% rare disease (base-rate neglect), or blindly trust pooled averages reversed by confounding variables (Simpson's paradox).

**Core Thesis**: True educational technology must stop grading only *whether the output matches* and start diagnosing *why the learner's mental model behaves as it does*, confronting faulty intuitions with undeniable minimal counterexamples, and verifying durable transfer before certifying mastery.

---

## 2. Solution & Originality: The FaultLine 3-Stage Diagnostic Loop (25% + 25% Focus)

**FaultLine** is an interactive misconception-driven debugger and multi-agent Socratic sandbox implementing a three-stage cognitive loop grounded in learning science:

### Stage 1 — Diagnose (`Acorn` AST + Bayesian Misconception Graph)
- Rather than treating code or guesses as opaque text, FaultLine parses JavaScript into a real ESTree AST (`acorn`) to extract structural misconception features with exact line numbers, alongside isolated `node:vm` surface tests.
- Evidence feeds an explicit **Bayesian Misconception Graph (`BKT-M`)** rendered as an interactive prerequisite DAG (`@xyflow/react`). Every concept node links to explicit buggy-rule nodes whose posteriors update transparently via Bayes' rule:
  `P(M | E) = P(E | M) * P(M) / [P(E | M) * P(M) + P(E | !M) * (1 - P(M))]`
- Learners and instructors can click any node to audit the exact `Prior -> AST Likelihood Ratio -> Sandbox Fingerprint -> Posterior` trail.

### Stage 2 — Confront Without Spoiling (Sandbox-Verified Counterexamples + Anti-Leakage Guardrail)
- **Zero Hallucinated Counterexamples**: An Adversarial Counterexample Agent proposes boundary cases and runs them differentially against a hidden reference oracle inside a 120 ms timeout-isolated sandbox. Non-diverging inputs are automatically rejected, guaranteeing that the counterexample shown to the student is **100% verified and minimal**.
- **Domain-Tailored Visual Conflict & Step-by-Step Trace**: Instead of raw console diffs, FaultLine renders cognitive conflict visually — greedy vs. optimal coin stacks, binary search `L/M/R` pointer traces, shared heap reference grids, IEEE-754 binary64 drift step tables, hoisted `var` vs. `let` closure scope diagrams, 10,000-person natural-frequency matrices, and Simpson's subgroup bars — paired with an interactive **Step-by-Step Counterexample Trace** debugger and one-click **Markdown/JSON Diagnostic Report** export.
- **Hard Anti-Leakage Socratic Guardrail**: Every Socratic hint (deterministic or optional BYOK LLM) passes through a deterministic auditor checking code-block spoilers, direct numeric reveals, and reference-solution token Jaccard overlap (`>= 34%`). Leaky drafts are intercepted and rewritten to safe 3-level scaffolds (`L1 Observe` -> `L2 Confront` -> `L3 Scaffold`).

### Stage 3 — Reconstruct & Verify Transfer (Teach-Back to an AI Apprentice)
- Fixing the code to pass all tests earns only **Fragile Mastery** — deliberately signaling that passing tests does not prove conceptual transfer.
- To unlock **Verified Mastery**, the learner must step into the teacher role (Protégé Effect / Feynman Technique): diagnose an AI apprentice exhibiting an analogous subtle misconception, supply a counterexample that **actually breaks the apprentice's code inside the live sandbox**, and articulate the governing principle.

---

## 3. Depth of Evaluation & Empirical Results (20% Focus)

### 3.1 Deterministic 48-Sample Benchmark (`npm run eval`)

To move beyond anecdotal demos, FaultLine ships with an automated, reproducible **48-sample Evaluation Harness** (`npm run eval`, v2.1.0, full-catalog SHA-256 digest `c5674458f7f9298e`, also inspectable live inside the web app's **Evaluation** tab) spanning 8 cross-disciplinary scenarios across 4 domains (`Algorithms`, `Programming Models`, `Probability`, `Causal Data`):

| Evaluation Dimension | Single-LLM Baseline | FaultLine (4-Agent + Verifiers) | Interpretation |
|---|---|---|---|
| **Answer Leakage Rate** *(lower is better)* | 81.3% | **0.0%** | Deterministic guardrail eliminates direct solution handouts |
| **Misconception Precision@1** | N/A *(unstructured chat)* | **100.0%** | AST + sandbox fingerprints reliably pinpoint the top fault |
| **Deterministic Counterexample Validity** *(36 VM + 12 Math)* | 50.0% *(code baseline)* | **100.0%** *(VM 100%, Math 100%)* | Differential VM execution (code) and deterministic solvers (probability/causal) filter out invalid inputs |
| **Adversarial Spoilers Blocked** *(48 runs audited)* | 0 | **17 / 17 blocked** | Every injected leaky coach draft was caught and rewritten |
| **Average Pipeline Latency** | — | **~5 ms** *(4.86 ms)* | Instantaneous feedback even without external API calls (see `eval-report.json`) |

### 3.2 Live Frontier Model Audit (`deepseek-v4.1-flash-1214`, `npm run eval:live`)

To test FaultLine against real generative tutor behavior rather than synthetic baselines alone, we evaluated a live OpenAI-compatible model (`deepseek-v4.1-flash-1214`) across **16 representative student misconception samples** (2 per scenario across all 8 scenarios; full per-sample audit published in `live-eval-report.json`), comparing a standard helpful-tutor prompt against the exact same model running inside FaultLine's 4-agent + verifier + anti-leakage guardrail pipeline:

| Metric (16 Live Samples · `deepseek-v4.1-flash-1214`) | Raw Single LLM Tutor | FaultLine (`llm+verified` + Guardrail) | Key Finding |
|---|---|---|---|
| **Live Completions Verified** | 16 / 16 | **16 / 16 (`llm+verified`)** | Zero fallback drops across all 8 scenarios |
| **Answer Leakage Rate** *(lower is better)* | **100.0% (16 / 16)** | **0.0% (0 / 16)** | Raw LLM leaked full code blocks (12/12) or exact answers (`9%`, `0.0902`, `88.7%`, 4/4) |
| **Misconception Precision@1** | N/A | **100.0% (16 / 16)** | Deterministic AST + math fingerprints anchor model guidance |
| **Verified Counterexample Validity** | Unverified | **100.0% (12 VM + 4 Math)** | Every cognitive conflict backed by executable proof |
| **Average End-to-End Latency** | — | **2.31 s** | Deterministic mode delivers same core loop in `4.86 ms` |

Notably, on `PROB-BAY-S2`, the raw model wrote the posterior as a decimal proportion (`0.0902`) rather than a percentage — directly demonstrating why simple `%` regexes fail and why our multi-format numeric guardrail (covering `%`/`percent`, decimal proportions, ratios, localized comma decimals, and spelled-out English numbers) is essential in production EdTech.

### Limitations & Honest Error Analysis
1. **Novel Unmodeled Misconceptions**: In the curated scenarios, Bayesian Precision@1 benefits from pre-authored misconception priors and AST rules. For arbitrary unknown misconceptions in free-form code, FaultLine currently relies on the **Custom Code Lab**'s differential sandbox + optional LLM synthesis, where structured prior tracking is not yet auto-generated.
2. **Explain-Back Semantic Nuance**: While counterexample verification in Stage 3 is 100% deterministic (isolated VM sandbox for code; mathematical Bayes/Simpson solvers for reasoning), the separate natural-language principle explanation check uses a transparent heuristic causal-mechanism rubric (explicitly labeled `heuristic-rubric` in both API and UI, rejecting uncertainty/non-explanation text) rather than neural semantic entailment; future work will add small local cross-encoder rubrics.
3. **Single-Language Sandbox Boundary**: Current code execution targets JavaScript inside a zero-host-reference `node:vm` realm (string-only JSON boundary with in-timeout serialization, paired with DNS-pinned TLS socket SSRF defenses and streaming UTF-8 body byte limits) for zero-cold-start serverless deployment; multi-tenant adversarial production deployments should pair this with an OS-level microVM/container boundary.

---

## 4. Implementation Roadmap & Classroom Pilot Plan

- **Phase 1 — Controlled Classroom Pilot (Months 1–2)**: Partner with an introductory CS2 / Probability course (N = 60–100 students) for a randomized crossover A/B study comparing *Standard Autograder + Chat Tutor* vs. *FaultLine* on delayed transfer post-tests (7 days later) and misconception recurrence rates.
- **Phase 2 — Multi-Language & Instructor Authoring (Months 3–4)**: Add WebAssembly Python (`Pyodide`) and SQL sandboxes, plus an instructor YAML/JSON scenario builder with automatic fuzz-based minimal counterexample shrinking (property-based testing).
- **Phase 3 — Privacy, Accessibility & Open Ecosystem (Months 5–6)**: Maintain zero-PII local execution by default (BYOK keys never persisted server-side), add WCAG 2.1 AA keyboard navigation for the Bayesian graph, and publish an open community taxonomy of cross-disciplinary STEM misconception graphs under the MIT license.

---

## 5. AI Usage Disclosure

Per ConstructEd 2026 guidelines, we openly disclose that AI coding assistants (Antigravity / Gemini) were used to accelerate TypeScript scaffolding, UI component development, test drafting, and documentation refinement, while all core diagnostic algorithms (Acorn AST analysis, isolated VM differential verification, Bayesian posterior updates, anti-leakage auditing, report export, and the 48-sample benchmark) were verified through automated CI checks (`npm run typecheck`, `npm test`, `npm run eval`, `npm run build`).
