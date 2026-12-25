# FaultLine — Build Beyond the Right Answer

[![CI](https://github.com/cxu130164-dot/faultline/actions/workflows/ci.yml/badge.svg)](https://github.com/cxu130164-dot/faultline/actions/workflows/ci.yml)

> **Misconception-Driven Interactive Debugger & Multi-Agent Socratic Sandbox**  
> Built for **ConstructEd 2026** and **ForgeHacks December 2026 (`AI + Education` & Vixentio Multi-Agent Track)**.  
> **Live Demo**: https://faultline-f9pt.netlify.app/  
> **Repository**: https://github.com/cxu130164-dot/faultline

![FaultLine Diagnostic Sandbox Hero View](./docs/screenshots/hero-sandbox.png)

### Visual Walkthrough (v3)

| Anti-Leakage Guardrail & 4-Agent Orchestration | Stage 3 Teach-Back (`Verified Mastery`) | Reproducible 48-Sample Benchmark |
|---|---|---|
| ![Guardrail & Multi-Agent Inspector](./docs/screenshots/guardrail-multiagent.png) | ![Stage 3 Teach-Back Verified Mastery](./docs/screenshots/teachback-verified.png) | ![48-Sample Evaluation Harness](./docs/screenshots/benchmark-48samples.png) |

Most AI tutors optimize for the **Right-Answer Illusion**: students paste a prompt, receive a polished solution, pass a few standard test cases, and walk away believing they understand — while deep conceptual bugs remain untouched.

**FaultLine** flips the paradigm from *answer generation* to **cognitive fault localization and transfer verification**:

1. **Diagnose (AST + Bayesian Misconception Graph):** Parses student JavaScript with a real `acorn` ESTree AST analyzer (or evaluates quantitative probability/causal hypotheses) and updates an explicit **Bayesian Misconception Graph (BKT-M)** with traceable prior-to-posterior likelihood ratios.
2. **Confront (Verified Minimal Counterexamples + Trace Stepper):** Executes student code against a server-side reference oracle inside a zero-host-reference isolated `node:vm` sandbox (120 ms hard timeout including in-sandbox JSON serialization, string-only boundary, no host constructors exposed) — and evaluates probability/causal scenarios via deterministic math solvers — to produce the **smallest verified counterexample** that breaks the learner's mental model, complete with an interactive **Step-by-Step Counterexample Trace** debugger and one-click **Markdown/JSON Diagnostic Report** export.
3. **Coach Without Spoiling (Anti-Leakage Socratic Guardrail):** Audits every Socratic coach draft with deterministic spoiler regexes, token-level Jaccard overlap against the reference solution, and normalized numeric/decimal/ratio leak detection for reasoning tasks, automatically intercepting and rewriting leaky drafts into 3-level scaffolded inquiry.
4. **Verify Transfer (Stage 3 Teach-Back):** Passing tests only awards **Fragile Mastery**. Learners earn **Verified Mastery** only by diagnosing an AI apprentice carrying an analogous hidden misconception and breaking the apprentice's code (via VM sandbox) or mathematical claim (via deterministic Bayes / Simpson reversal verifier) with their own counterexample.

---

## System Architecture

```mermaid
flowchart LR
    U["Student Code / Reasoning"] --> A1["Agent 1: Diagnostician<br/>Acorn AST + Surface Tests"]
    A1 --> BG["Bayesian Misconception Graph<br/>P(M | E) Posterior Engine"]
    BG --> A2["Agent 2: Adversarial Counterexample<br/>Candidate Synthesis & Ranking"]
    A2 <-->|"Differential Verification<br/>(Reject Non-Diverging)"| SB["Isolated VM Sandbox<br/>& Deterministic Solvers"]
    SB --> BG
    SB --> A3["Agent 3: Socratic Coach<br/>3-Level Scaffold + Optional LLM"]
    A3 --> A4["Agent 4: Guardrail & Verifier<br/>Anti-Leakage Audit + Mastery FSM"]
    A4 -->|"Spoiler Intercepted -> Rewrite"| A3
    A4 --> UI["Interactive Graph, Visual Counterexample<br/>& Live Multi-Agent Inspector"]
    UI --> TB["Stage 3: Teach-Back Apprentice<br/>Fragile -> Verified Mastery"]
```

---

## Multi-Agent Orchestration (Vixentio Highlight)

FaultLine coordinates **4 specialized agents** paired with **2 deterministic verifiers**, exposed transparently inside the UI's **Live Multi-Agent Orchestration Inspector**:

| # | Agent | Responsibility | Deterministic Tooling / Verification Loop |
|---|---|---|---|
| 1 | **Diagnostician Agent** | Extracts AST fault signatures, runs surface tests, and initializes misconception priors | `acorn_ast_parser`, `vm_surface_runner`, `bayesian_prior_init` |
| 2 | **Adversarial Counterexample Agent** | Probes candidate counterexamples and ranks by minimality | Paired with `differential_vm_sandbox` — rejects non-diverging/hallucinated inputs before updating Bayesian posteriors |
| 3 | **Socratic Coach Agent** | Produces Level 1 / 2 / 3 scaffolded hints grounded strictly in the verified counterexample | `scaffold_ladder` + optional live LLM (`OpenAI` / `Gemini` / `OpenRouter` / `DeepSeek` via BYOK) |
| 4 | **Guardrail & Mastery Verifier Agent** | Audits coach drafts for code/numeric answer leakage; runs Stage 3 Teach-Back apprentice challenges | `token_jaccard_auditor`, `spoiler_pattern_guard`, `apprentice_vm_sandbox` |

---

## Cross-Disciplinary Scenario Suite (8 Curated Scenarios + Custom Code Lab)

1. **Greedy Coin Change Trap** (`Algorithms`) — Passes 100% of U.S. currency tests `[1, 5, 10, 25]`; exposed via `[1, 3, 4], 6` and `[2, 5], 6` visual coin stacks.
2. **Binary Search Loop Invariant Fault-Line** (`Algorithms`) — Catches closed-interval `left < right` off-by-one and unfloored `(left + right) / 2` midpoint bugs with step-by-step `L/M/R` pointer traces.
3. **Shared Reference Matrix Aliasing** (`Programming Models`) — Exposes `Array(rows).fill(Array(cols).fill(0))` heap pointer aliasing on 2D grids.
4. **Recursion Odd-Branch & Negative-Exponent Collapse** (`Algorithms`) — Catches silent odd-factor drops and `Math.floor(-1 / 2) === -1` stack overflows.
5. **Medical Test Base-Rate Paradox** (`Probability`) — Dismantles the 99%-accuracy prosecutor's fallacy using a deterministic 10,000-person natural-frequency cohort.
6. **Simpson's Paradox in Clinical Trials** (`Causal Data`) — Reveals how unequal severity confounding reverses pooled treatment averages.
7. **IEEE-754 Floating-Point Equality** (`Programming Models`) — Passes integer and binary-exact (`0.5 + 0.25`) tests while silently failing `0.1 + 0.2 === 0.3` due to binary64 ULP drift.
8. **Loop `var` Closure Capture Trap** (`Programming Models`) — Passes empty, single-item, and uniform arrays while clobbering deferred callbacks over a shared hoisted `var` binding.
9. **Custom Code Lab** — Paste any JavaScript student function, reference oracle, and probe inputs for live Acorn AST + differential minimal counterexample discovery.

---

## Reproducible Evaluation Benchmark (48 Samples)

Run the full evaluation harness locally at any time via `npm run eval` (also viewable live in the **Evaluation (48 Samples)** tab), or compare any live OpenAI-compatible model against FaultLine's guardrail via `npm run eval:live`:

| Metric | Single-LLM Baseline | FaultLine (4-Agent + Verifiers) |
|---|---|---|
| **Answer Leakage Rate** *(lower is better)* | 81.3% | **0.0%** |
| **Misconception Precision@1** | N/A *(no structured graph)* | **100.0%** |
| **Deterministic Counterexample Validity** *(36 VM + 12 Math)* | 50.0% *(code baseline)* | **100.0%** *(VM 100%, Math 100%)* |
| **Guardrail Spoiler Interceptions** | 0 | **17 / 17 blocked (100%)** |
| **Average Pipeline Latency** | — | **~5–6 ms** *(deterministic mode; see `eval-report.json`)* |

---

## Quick Start

FaultLine runs **100% out-of-the-box with zero API keys required** (Instant Deterministic Mode) and optionally supports any OpenAI-compatible LLM via the in-app **BYOK Settings** drawer or `.env.local`.

```bash
# 1. Install dependencies
npm install

# 2. Run unit, integration & security test suite (28 Vitest tests)
npm test

# 3. Reproduce the 48-sample benchmark (writes eval-report.json)
npm run eval

# 4. Optional: compare a live OpenAI-compatible LLM (reads .env.local)
npm run eval:live

# 5. Launch local dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Optional Live LLM Environment Variables

Copy `.env.example` to `.env.local` if you want server-side LLM augmentation:

```bash
FAULTLINE_LLM_API_KEY=your-key
FAULTLINE_LLM_BASE_URL=https://api.openai.com/v1
FAULTLINE_LLM_MODEL=gpt-4o-mini
```

Every LLM response still passes through the deterministic **Anti-Leakage Socratic Guardrail** before reaching learners.

---

## Verification & Testing

- `npm run typecheck` — Strict TypeScript verification (`tsc --noEmit`)
- `npm test` — Full 28-test Vitest suite covering Acorn AST analysis (greedy, binary search, heap aliasing, recursion, IEEE-754 floats, hoisted `var` closures), zero-host-reference VM escape & getter-timeout hardening, SSRF & env-key isolation, client catalog projection & allowlist parity, multi-format reasoning numeric guardrail checks, Bayesian posterior updates, multi-turn Socratic follow-up, deterministic math Teach-Back verification, Custom Code Lab limits, digest-verified benchmark snapshots, and the 48-sample benchmark (36 code VM + 12 reasoning math)
- `npm run build` — Verified Next.js production build (deployed live on Netlify at https://faultline-f9pt.netlify.app/)

## License

MIT — see [LICENSE](./LICENSE).
