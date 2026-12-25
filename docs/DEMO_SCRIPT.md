# FaultLine — 2:40 Demo Video Recording Script

Target duration: **2 minutes 40 seconds** (strictly under ForgeHacks' 3-minute hard cap; also ideal for ConstructEd 2026).  
Recommended capture settings: **1440x900** (or 1920x1080 at 125% browser zoom), dark mode UI, crisp microphone or clean TTS voiceover.

---

## Segment 1 (0:00 – 0:25) — The Problem: The Right-Answer Illusion

- **On Screen**: Open FaultLine on `Greedy Coin Change Trap`. Highlight `Surface Sample Tests: 3/3 Passed` alongside the `RIGHT-ANSWER ILLUSION EXPOSED` badge.
- **Voiceover**:
  > "When students get stuck on STEM homework today, they ask an AI chatbot, copy a polished solution, pass a few standard test cases, and walk away thinking they learned. In learning science, that is the Right-Answer Illusion. Look at this greedy coin-change function: it passes 3 out of 3 U.S. currency tests, yet the learner's underlying mental model is completely broken."

---

## Segment 2 (0:25 – 0:55) — Stage 1 & 2: Diagnose + Verified Minimal Counterexample + Stepper

- **On Screen**: Point to the right panel: `Sandbox-Verified Minimal Counterexample` (`coins=[1, 3, 4], amount=6`, `3` vs `2`, coin stacks `4 + 1 + 1` vs `3 + 3`). Click **Replay** (or `S1 -> Divergence`) inside **Step-by-Step Counterexample Trace**, then scroll slightly to click the red node on the **Bayesian Misconception Graph (BKT-M)** to show the `Prior -> AST -> Sandbox -> Posterior` trail.
- **Voiceover**:
  > "FaultLine flips AI tutoring from answer generation to cognitive fault localization. Instead of guessing from raw text, our Diagnostician parses JavaScript with a real Acorn AST analyzer, then pairs an Adversarial Counterexample Agent with an isolated Node VM sandbox. Non-diverging inputs are automatically rejected, leaving the smallest verified counterexample — `[1, 3, 4]` for target `6` — with a step-by-step divergence trace and a live Bayesian Misconception Graph you can click to audit every posterior update."

---

## Segment 3 (0:55 – 1:25) — 4-Agent Orchestration & Anti-Leakage Guardrail (Vixentio Highlight)

- **On Screen**: Check **Test Anti-Leakage Guardrail (simulate spoiler draft)**, click **Diagnose Mental Model**, show the red **Anti-Leakage Guardrail Intercepted Spoiler Draft** card, switch Scaffold `L1 -> L2`, and expand **Live Multi-Agent Orchestration Inspector** showing all 4 agents, tools, latencies, and `intercepted` verdict.
- **Voiceover**:
  > "Under the hood, FaultLine orchestrates four specialized agents with deterministic verification loops. Watch what happens when we simulate a standard LLM trying to blurt out the full DP solution: Agent 4 — our deterministic Anti-Leakage Guardrail — catches the spoiler via pattern rules and reference-token Jaccard overlap, blocks it in real time, and rewrites it into a safe three-level Socratic prompt. Every agent handoff is transparent inside the Multi-Agent Inspector."

---

## Segment 4 (1:25 – 1:55) — Stage 3: Teach-Back Transfer (Fragile -> Verified Mastery)

- **On Screen**: Click the `Dynamic Programming Fix` preset so mastery changes to `Fragile Mastery`. Scroll to **Stage 3: Teach-Back Verification**, pick the correct misconception diagnosis, type `[[1, 3, 4], 6]`, enter a 1-sentence explanation, and click **Verify Transfer**. Show the green `Verified Mastery` upgrade!
- **Voiceover**:
  > "Passing tests in FaultLine only earns Fragile Mastery. To earn Verified Mastery, the student must teach back: diagnose an AI apprentice carrying an analogous flaw, and submit a counterexample that actually breaks the apprentice's code inside our live sandbox. Once verified, the Bayesian graph upgrades to Verified Mastery — and educators can export a full Markdown or JSON diagnostic report in one click."

---

## Segment 5 (1:55 – 2:20) — Cross-Disciplinary Breadth + Custom Code Lab

- **On Screen**: Quick-click **IEEE-754 Floating-Point Equality** (`0.1 + 0.2 = 0.30000000000000004`), **Medical Test Base-Rate Paradox** (10,000-person natural-frequency visual), and **Custom Code Lab** (click Run on the Kadane all-negative trap).
- **Voiceover**:
  > "FaultLine generalizes across eight STEM scenarios — from IEEE-754 floating-point drift and hoisted `var` closures to the medical base-rate paradox and Simpson's paradox — plus a Custom Code Lab where teachers can paste any JavaScript problem for live differential counterexample discovery."

---

## Segment 6 (2:20 – 2:40) — Reproducible 48-Sample Evaluation & Closing

- **On Screen**: Click the **Evaluation (48 Samples)** tab showing `0%` Answer Leakage vs `81.3%` Single-LLM Baseline, `100%` Precision@1, `100%` Sandbox-Verified Counterexample Validity, and `17/17` blocked spoilers. Show the GitHub repo URL and live Netlify link (`https://faultline-f9pt.netlify.app/`).
- **Voiceover**:
  > "Finally, everything is empirically measurable. Across our reproducible 48-sample evaluation harness, FaultLine cuts answer leakage from 81.3% down to 0%, achieves 100% sandbox-verified counterexample validity, and runs in roughly 5 milliseconds locally with zero API keys required. FaultLine — built beyond the right answer."
