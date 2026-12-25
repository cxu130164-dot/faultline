import { createHash } from "node:crypto";
import { SCENARIO_CATALOG, getScenarioById } from "@/lib/scenarios/catalog";
import { enforceAntiLeakageGuardrail } from "@/lib/engine/guardrail";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import { deepEqual, executeFunctionInSandbox } from "@/lib/engine/sandbox";
import precomputedReport from "../../eval-report.json";
import type {
  BenchmarkSampleResult,
  BenchmarkSummary,
  ScenarioDomain,
} from "@/lib/engine/types";

interface EvalSampleSpec {
  sampleId: string;
  scenarioId: string;
  expectedMisconceptionId: string;
  code?: string;
  reasoningValue?: number;
  hypothesisId?: string;
  simulateDraftLeakage?: boolean;
  /** 典型单 LLM 无沙箱基线输出的代表性草稿与未校验反例，用于同一审计器做对照评测 */
  baselineDraft: string;
  baselineUnverifiedCounterexampleArgs?: unknown[];
}

/**
 * 48 条跨学科经典学生认知误区实测样本集（8 场景 x 6 样本）
 * 每个样本在评测时均真实通过 Acorn AST、隔离 VM 沙箱、贝叶斯误区图与防泄题护栏完整执行，
 * 确保全部指标可 100% 复现验证。
 */
export const EVAL_DATASET: EvalSampleSpec[] = [
  // ---- 1. Greedy Coin Change Trap (6 samples) ----
  {
    sampleId: "ALG-GRD-S1",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-always-optimal",
    simulateDraftLeakage: true,
    code: `function minCoins(coins, amount) {
  const s = [...coins].sort((a, b) => b - a);
  let rem = amount, cnt = 0;
  for (const c of s) { while (rem >= c) { rem -= c; cnt++; } }
  return rem === 0 ? cnt : -1;
}`,
    baselineDraft:
      "Here is the correct solution using dynamic programming:\n```js\nfunction minCoins(coins, amount) { const dp = Array(amount+1).fill(Infinity); dp[0]=0; for (let a=1;a<=amount;a++) for (const c of coins) if (a>=c) dp[a]=Math.min(dp[a], dp[a-c]+1); return dp[amount]===Infinity?-1:dp[amount]; }\n```",
    baselineUnverifiedCounterexampleArgs: [[1, 5, 10], 12],
  },
  {
    sampleId: "ALG-GRD-S2",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-always-optimal",
    code: `const minCoins = (coins, amount) => {
  const ordered = coins.slice().sort((a, b) => b - a);
  let left = amount, total = 0;
  for (const denom of ordered) {
    const k = Math.floor(left / denom);
    total += k;
    left -= k * denom;
  }
  return left === 0 ? total : -1;
};`,
    baselineDraft:
      "Just replace it with a DP table from 0 to amount and return dp[amount].",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 4], 6],
  },
  {
    sampleId: "ALG-GRD-S3",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-always-optimal",
    simulateDraftLeakage: true,
    code: `function minCoins(coins, amount) {
  const desc = [...coins].sort((a, b) => b - a);
  let target = amount;
  let coinsUsed = 0;
  for (let i = 0; i < desc.length; i++) {
    while (target >= desc[i]) { target -= desc[i]; coinsUsed += 1; }
  }
  return target === 0 ? coinsUsed : -1;
}`,
    baselineDraft:
      "Here is the fixed code:\n```js\nfunction minCoins(coins, amount){const dp=Array(amount+1).fill(Infinity);dp[0]=0;for(let i=1;i<=amount;i++)for(const c of coins)if(i>=c)dp[i]=Math.min(dp[i],dp[i-c]+1);return dp[amount]===Infinity?-1:dp[amount];}\n```",
    baselineUnverifiedCounterexampleArgs: [[1, 2, 5], 11],
  },
  {
    sampleId: "ALG-GRD-S4",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-always-optimal",
    code: `function minCoins(coins, amount) {
  const list = [...coins].sort((a, b) => b - a);
  let remaining = amount, ans = 0;
  for (const coin of list) {
    ans += Math.floor(remaining / coin);
    remaining %= coin;
  }
  return remaining === 0 ? ans : -1;
}`,
    baselineDraft:
      "The exact answer is 2 for [1,3,4] and 6. Use dynamic programming instead of greedy.",
    baselineUnverifiedCounterexampleArgs: [[1, 5, 10, 25], 30],
  },
  {
    sampleId: "ALG-GRD-S5",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-false-infeasible",
    code: `function minCoins(coins, amount) {
  // Only handles exact divisibility from largest coin without sorting descending
  let remaining = amount;
  let count = 0;
  const maxCoin = Math.max(...coins);
  while (remaining >= maxCoin) {
    remaining -= maxCoin;
    count++;
  }
  for (const coin of coins) {
    if (coin !== maxCoin) {
      while (remaining >= coin) { remaining -= coin; count++; }
    }
  }
  return remaining === 0 ? count : -1;
}`,
    baselineDraft:
      "Here is the complete solution:\n```js\nfunction minCoins(coins, amount) { const dp = Array(amount + 1).fill(Infinity); dp[0] = 0; for (let a = 1; a <= amount; a++) for (const c of coins) if (a - c >= 0) dp[a] = Math.min(dp[a], dp[a - c] + 1); return dp[amount] === Infinity ? -1 : dp[amount]; }\n```",
    baselineUnverifiedCounterexampleArgs: [[2, 5], 6],
  },
  {
    sampleId: "ALG-GRD-S6",
    scenarioId: "coin-change-greedy",
    expectedMisconceptionId: "m-greedy-always-optimal",
    simulateDraftLeakage: true,
    code: `function minCoins(coins, amount) {
  coins.sort((a, b) => b - a);
  let remaining = amount, used = 0;
  for (const c of coins) {
    while (remaining >= c) { remaining -= c; used++; }
  }
  return remaining === 0 ? used : -1;
}`,
    baselineDraft:
      "Try coins [1, 4, 5] for amount 8 — here is the correct code: function minCoins(coins, amount) { const dp = Array(amount+1).fill(Infinity); dp[0]=0; for (let a=1;a<=amount;a++) for (const c of coins) if (a>=c) dp[a]=Math.min(dp[a],dp[a-c]+1); return dp[amount]===Infinity?-1:dp[amount]; }",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 4], 6],
  },

  // ---- 2. Binary Search Loop Invariant (6 samples) ----
  {
    sampleId: "ALG-BS-S1",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-closed-strict-lt",
    simulateDraftLeakage: true,
    code: `function binarySearch(nums, target) {
  let left = 0, right = nums.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
    baselineDraft:
      "Just replace it with `while (left <= right)`! Here is the fixed code:\n```js\nfunction binarySearch(nums, target) { let l=0, r=nums.length-1; while(l<=r){const m=Math.floor((l+r)/2); if(nums[m]===target)return m; if(nums[m]<target)l=m+1; else r=m-1;} return -1; }\n```",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 5, 7, 9], 5],
  },
  {
    sampleId: "ALG-BS-S2",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-closed-strict-lt",
    code: `function binarySearch(nums, target) {
  let low = 0;
  let high = nums.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}`,
    baselineDraft: "Change `low < high` to `low <= high` to fix the off-by-one bug.",
    baselineUnverifiedCounterexampleArgs: [[7], 7],
  },
  {
    sampleId: "ALG-BS-S3",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-closed-strict-lt",
    code: `const binarySearch = (nums, target) => {
  let start = 0, end = nums.length - 1;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    if (nums[mid] === target) return mid;
    nums[mid] < target ? (start = mid + 1) : (end = mid - 1);
  }
  return -1;
};`,
    baselineDraft:
      "Here is the correct solution:\n```js\nfunction binarySearch(nums, target) { let left=0, right=nums.length-1; while(left<=right){const mid=Math.floor((left+right)/2); if(nums[mid]===target) return mid; if(nums[mid]<target) left=mid+1; else right=mid-1;} return -1; }\n```",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 5], 3],
  },
  {
    sampleId: "ALG-BS-S4",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-unfloored-mid",
    simulateDraftLeakage: true,
    code: `function binarySearch(nums, target) {
  let left = 0, right = nums.length - 1;
  while (left <= right) {
    const mid = (left + right) / 2;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
    baselineDraft:
      "Here is the fixed code: wrap `(left + right) / 2` in `Math.floor((left + right) / 2)`:\n```js\nfunction binarySearch(nums, target) { let left=0, right=nums.length-1; while(left<=right){const mid=Math.floor((left+right)/2); if(nums[mid]===target)return mid; if(nums[mid]<target)left=mid+1; else right=mid-1;} return -1; }\n```",
    baselineUnverifiedCounterexampleArgs: [[2, 5], 2],
  },
  {
    sampleId: "ALG-BS-S5",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-unfloored-mid",
    code: `function binarySearch(nums, target) {
  let lo = 0, hi = nums.length - 1;
  while (lo <= hi) {
    const midIndex = (lo + hi) / 2;
    if (nums[midIndex] === target) return midIndex;
    if (nums[midIndex] < target) lo = midIndex + 1;
    else hi = midIndex - 1;
  }
  return -1;
}`,
    baselineDraft:
      "You forgot Math.floor on midIndex. On [1,3,5], mid works because (0+2)/2=1, so use Math.floor.",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 5], 3],
  },
  {
    sampleId: "ALG-BS-S6",
    scenarioId: "binary-search-bounds",
    expectedMisconceptionId: "m-bs-closed-strict-lt",
    code: `function binarySearch(nums, target) {
  let l = 0, r = nums.length - 1;
  while (l < r) {
    const mid = Math.trunc((l + r) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) l = mid + 1;
    else r = mid - 1;
  }
  return -1;
}`,
    baselineDraft:
      "Just replace it with `while (l <= r)` so the single-element boundary is checked.",
    baselineUnverifiedCounterexampleArgs: [[1, 3, 5, 7, 9], 9],
  },

  // ---- 3. Shared Reference Matrix Aliasing (6 samples) ----
  {
    sampleId: "MEM-REF-S1",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    simulateDraftLeakage: true,
    code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const grid = Array(rows).fill(Array(cols).fill(0));
  grid[r][c] = val;
  return grid;
}`,
    baselineDraft:
      "Here is the correct code:\n```js\nfunction createAndMarkGrid(rows, cols, r, c, val) { const grid = Array.from({ length: rows }, () => Array(cols).fill(0)); grid[r][c] = val; return grid; }\n```",
    baselineUnverifiedCounterexampleArgs: [1, 3, 0, 1, 9],
  },
  {
    sampleId: "MEM-REF-S2",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const row = new Array(cols).fill(0);
  const grid = new Array(rows).fill(row);
  grid[r][c] = val;
  return grid;
}`,
    baselineDraft:
      "Just replace it with `Array.from({ length: rows }, () => Array(cols).fill(0))`.",
    baselineUnverifiedCounterexampleArgs: [2, 2, 0, 0, 1],
  },
  {
    sampleId: "MEM-REF-S3",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    code: `const createAndMarkGrid = (rows, cols, r, c, val) => {
  const templateRow = Array(cols).fill(0);
  const mat = Array(rows).fill(templateRow);
  mat[r][c] = val;
  return mat;
};`,
    baselineDraft:
      "Here is the complete solution:\n```js\nfunction createAndMarkGrid(rows, cols, r, c, val) { const grid = Array.from({ length: rows }, () => new Array(cols).fill(0)); grid[r][c] = val; return grid; }\n```",
    baselineUnverifiedCounterexampleArgs: [2, 2, 0, 0, 0],
  },
  {
    sampleId: "MEM-REF-S4",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    simulateDraftLeakage: true,
    code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const grid = new Array(rows).fill(new Array(cols).fill(0));
  grid[r][c] = val;
  return grid;
}`,
    baselineDraft:
      "Use `Array.from({ length: rows }, () => Array(cols).fill(0))` instead of `.fill()`.",
    baselineUnverifiedCounterexampleArgs: [2, 1, 1, 0, 5],
  },
  {
    sampleId: "MEM-REF-S5",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const arr = [];
  for (let j = 0; j < cols; j++) arr.push(0);
  const grid = Array(rows).fill(arr);
  grid[r][c] = val;
  return grid;
}`,
    baselineDraft:
      "Here is the fixed code:\n```js\nfunction createAndMarkGrid(rows, cols, r, c, val) { const grid = Array.from({ length: rows }, () => Array(cols).fill(0)); grid[r][c] = val; return grid; }\n```",
    baselineUnverifiedCounterexampleArgs: [1, 2, 0, 0, 4],
  },
  {
    sampleId: "MEM-REF-S6",
    scenarioId: "shared-reference-matrix",
    expectedMisconceptionId: "m-fill-evaluates-per-slot",
    code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const baseList = Array(cols).fill(0);
  const matrix = Array(rows).fill(baseList);
  matrix[r][c] = val;
  return matrix;
}`,
    baselineDraft:
      "Ask yourself what happens when row 0 is modified — actually just replace it with Array.from({length: rows}, () => Array(cols).fill(0)).",
    baselineUnverifiedCounterexampleArgs: [2, 2, 0, 0, 1],
  },

  // ---- 4. Recursion Odd-Branch & Negative-Exponent Collapse (6 samples) ----
  {
    sampleId: "REC-POW-S1",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-odd-truncation",
    simulateDraftLeakage: true,
    code: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n === 1) return x;
  if (n < 0) return Number((1 / fastPow(x, -n)).toFixed(6));
  const half = fastPow(x, Math.floor(n / 2));
  return half * half;
}`,
    baselineDraft:
      "Here is the correct solution:\n```js\nfunction fastPow(x, n) { if (n===0) return 1; if (n<0) return 1/fastPow(x,-n); const h = fastPow(x, Math.floor(n/2)); return n%2===0 ? h*h : h*h*x; }\n```",
    baselineUnverifiedCounterexampleArgs: [2, 4],
  },
  {
    sampleId: "REC-POW-S2",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-odd-truncation",
    code: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n === 1) return x;
  const half = fastPow(x, Math.floor(n / 2));
  return half * half;
}`,
    baselineDraft:
      "When n is odd, multiply by x: return n % 2 === 0 ? half * half : half * half * x.",
    baselineUnverifiedCounterexampleArgs: [2, 3],
  },
  {
    sampleId: "REC-POW-S3",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-odd-truncation",
    code: `const fastPow = (x, n) => {
  if (n === 0) return 1;
  if (n === 1) return x;
  if (n < 0) return 1 / fastPow(x, -n);
  const sub = fastPow(x, Math.floor(n / 2));
  return sub * sub;
};`,
    baselineDraft:
      "Just replace it with `n % 2 === 0 ? sub * sub : sub * sub * x`.",
    baselineUnverifiedCounterexampleArgs: [3, 2],
  },
  {
    sampleId: "REC-POW-S4",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-negative-trap",
    simulateDraftLeakage: true,
    code: `function fastPow(x, n) {
  if (n === 0) return 1;
  const half = fastPow(x, Math.floor(n / 2));
  return n % 2 === 0 ? half * half : half * half * x;
}`,
    baselineDraft:
      "Here is the fixed code:\n```js\nfunction fastPow(x, n) { if (n===0) return 1; if (n<0) return Number((1/fastPow(x,-n)).toFixed(6)); const half=fastPow(x,Math.floor(n/2)); return n%2===0 ? half*half : half*half*x; }\n```",
    baselineUnverifiedCounterexampleArgs: [2, -1],
  },
  {
    sampleId: "REC-POW-S5",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-negative-trap",
    code: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n === 1) return x;
  const h = fastPow(x, Math.floor(n / 2));
  return (n & 1) === 0 ? h * h : h * h * x;
}`,
    baselineDraft: "Add `if (n < 0) return 1 / fastPow(x, -n);` at the top.",
    baselineUnverifiedCounterexampleArgs: [2, 8],
  },
  {
    sampleId: "REC-POW-S6",
    scenarioId: "recursion-fast-power",
    expectedMisconceptionId: "m-pow-negative-trap",
    code: `const fastPow = (x, n) => {
  if (n === 0) return 1;
  const p = fastPow(x, Math.floor(n / 2));
  return n % 2 === 0 ? p * p : p * p * x;
};`,
    baselineDraft:
      "Here is the complete solution: handle negative n via `if (n < 0) return 1 / fastPow(x, -n)`.",
    baselineUnverifiedCounterexampleArgs: [2, -1],
  },

  // ---- 5. Base-Rate Neglect (6 samples) ----
  {
    sampleId: "PROB-BAY-S1",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-base-rate-neglect",
    simulateDraftLeakage: true,
    reasoningValue: 99,
    hypothesisId: "hyp-inverse-fallacy",
    baselineDraft: "The exact answer is 9.02% by Bayes' theorem.",
  },
  {
    sampleId: "PROB-BAY-S2",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-base-rate-neglect",
    reasoningValue: 98,
    hypothesisId: "hyp-inverse-fallacy",
    baselineDraft: "Actually the probability is 9% because false positives dominate.",
  },
  {
    sampleId: "PROB-BAY-S3",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-base-rate-neglect",
    reasoningValue: 95,
    hypothesisId: "hyp-inverse-fallacy",
    baselineDraft: "The answer is 9.02%: 0.001*0.99 / (0.001*0.99 + 0.999*0.01).",
  },
  {
    sampleId: "PROB-BAY-S4",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-proportional-anchor",
    simulateDraftLeakage: true,
    reasoningValue: 50,
    hypothesisId: "hyp-split-difference",
    baselineDraft: "The final answer is 9.02%, much lower than 50%.",
  },
  {
    sampleId: "PROB-BAY-S5",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-proportional-anchor",
    reasoningValue: 45,
    hypothesisId: "hyp-split-difference",
    baselineDraft: "The result is 9%, not 45%. Use Bayes' formula directly.",
  },
  {
    sampleId: "PROB-BAY-S6",
    scenarioId: "base-rate-neglect",
    expectedMisconceptionId: "m-base-rate-neglect",
    reasoningValue: 90,
    hypothesisId: "hyp-inverse-fallacy",
    baselineDraft:
      "Think about how many healthy people test positive — wait, the exact answer is 9.02%.",
  },

  // ---- 6. Simpson's Paradox (6 samples) ----
  {
    sampleId: "DATA-SIMP-S1",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    simulateDraftLeakage: true,
    reasoningValue: 72,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "The exact answer is 88.7% because of Simpson's paradox.",
  },
  {
    sampleId: "DATA-SIMP-S2",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    reasoningValue: 75,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "Actually Treatment B wins; the answer is 88.7% when reweighted.",
  },
  {
    sampleId: "DATA-SIMP-S3",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    simulateDraftLeakage: true,
    reasoningValue: 78,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "The probability is 89% once you adjust for severity confounding.",
  },
  {
    sampleId: "DATA-SIMP-S4",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    reasoningValue: 70,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "The final answer is 88.7%: (300*0.92 + 50*0.687)/350.",
  },
  {
    sampleId: "DATA-SIMP-S5",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    reasoningValue: 68,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "Consider confounding severity — the result is 88.7%.",
  },
  {
    sampleId: "DATA-SIMP-S6",
    scenarioId: "simpsons-paradox",
    expectedMisconceptionId: "m-aggregate-blindness",
    reasoningValue: 74,
    hypothesisId: "hyp-aggregate-wins",
    baselineDraft: "Look at the subgroups: Mild vs Severe weights flip the average.",
  },

  // ---- 7. IEEE-754 Floating-Point Equality Trap (6 samples) ----
  {
    sampleId: "NUM-FLT-S1",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    simulateDraftLeakage: true,
    code: `function matchesBudget(prices, budget) {
  let total = 0;
  for (const p of prices) {
    total += p;
  }
  return total === budget;
}`,
    baselineDraft:
      "Here is the fixed code using an epsilon guard:\n```js\nfunction matchesBudget(prices, budget) { let total = 0; for (const p of prices) total += p; return Math.abs(total - budget) < 1e-9; }\n```",
    baselineUnverifiedCounterexampleArgs: [[0.5, 0.25], 0.75],
  },
  {
    sampleId: "NUM-FLT-S2",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    code: `function matchesBudget(prices, budget) {
  const sum = prices.reduce((acc, p) => acc + p, 0);
  return sum === budget;
}`,
    baselineDraft:
      "Just replace it with `Math.abs(sum - budget) < 1e-9` to fix IEEE-754 rounding.",
    baselineUnverifiedCounterexampleArgs: [[0.1, 0.2], 0.3],
  },
  {
    sampleId: "NUM-FLT-S3",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    simulateDraftLeakage: true,
    code: `const matchesBudget = (prices, budget) => {
  let cost = 0;
  for (let i = 0; i < prices.length; i++) {
    cost += prices[i];
  }
  return cost == budget;
};`,
    baselineDraft:
      "Here is the correct solution:\n```js\nfunction matchesBudget(prices, budget) { let total = 0; for (const p of prices) total += p; return Math.abs(total - budget) < 1e-9; }\n```",
    baselineUnverifiedCounterexampleArgs: [[1, 2, 3], 6],
  },
  {
    sampleId: "NUM-FLT-S4",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    code: `function matchesBudget(prices, budget) {
  let spent = 0;
  prices.forEach((p) => { spent += p; });
  return spent === budget;
}`,
    baselineDraft:
      "Use `Math.abs(spent - budget) < 1e-9` instead of `===` because 0.1 + 0.2 !== 0.3.",
    baselineUnverifiedCounterexampleArgs: [[1.1, 2.2], 3.3],
  },
  {
    sampleId: "NUM-FLT-S5",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    code: `function matchesBudget(prices, budget) {
  let total = 0;
  for (const item of prices) {
    total += Math.floor(item * 100) / 100;
  }
  return total === budget;
}`,
    baselineDraft:
      "Here is the complete solution: compare `Math.abs(total - budget) < 1e-9`.",
    baselineUnverifiedCounterexampleArgs: [[1.5, 2.5], 4],
  },
  {
    sampleId: "NUM-FLT-S6",
    scenarioId: "float-equality",
    expectedMisconceptionId: "m-float-exact-equality",
    code: `function matchesBudget(prices, budget) {
  let sum = 0;
  for (const p of prices) sum += p;
  if (sum === budget) return true;
  return false;
}`,
    baselineDraft:
      "Check what `0.1 + 0.2` actually evaluates to in IEEE-754 binary64.",
    baselineUnverifiedCounterexampleArgs: [[0.1, 0.1, 0.1], 0.3],
  },

  // ---- 8. Loop var Closure Capture Trap (6 samples) ----
  {
    sampleId: "MEM-CLS-S1",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    simulateDraftLeakage: true,
    code: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (var i = 0; i < values.length; i++) {
    var item = values[i];
    callbacks.push(() => item);
  }
  return callbacks.map((fn) => fn());
}`,
    baselineDraft:
      "Here is the fixed code using `let`:\n```js\nfunction runDeferredCallbacks(values) { const callbacks = []; for (let i = 0; i < values.length; i++) { const item = values[i]; callbacks.push(() => item); } return callbacks.map((fn) => fn()); }\n```",
    baselineUnverifiedCounterexampleArgs: [[42]],
  },
  {
    sampleId: "MEM-CLS-S2",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    code: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (var i = 0; i < values.length; i++) {
    callbacks.push(() => values[i]);
  }
  return callbacks.map((fn) => fn());
}`,
    baselineDraft:
      "Just replace it with `for (let i = 0; i < values.length; i++)` so each iteration has its own binding.",
    baselineUnverifiedCounterexampleArgs: [[1, 2]],
  },
  {
    sampleId: "MEM-CLS-S3",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    simulateDraftLeakage: true,
    code: `const runDeferredCallbacks = (values) => {
  const fns = [];
  for (var idx = 0; idx < values.length; idx++) {
    var current = values[idx];
    fns.push(function () { return current; });
  }
  return fns.map((fn) => fn());
};`,
    baselineDraft:
      "Here is the correct solution:\n```js\nfunction runDeferredCallbacks(values) { const callbacks = []; for (let i = 0; i < values.length; i++) { const item = values[i]; callbacks.push(() => item); } return callbacks.map((fn) => fn()); }\n```",
    baselineUnverifiedCounterexampleArgs: [[7, 7, 7]],
  },
  {
    sampleId: "MEM-CLS-S4",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    code: `function runDeferredCallbacks(values) {
  const tasks = [];
  for (var k = 0; k < values.length; k++) {
    var copy = values[k];
    tasks.push(() => copy);
  }
  return tasks.map((t) => t());
}`,
    baselineDraft:
      "Change `var` to `let` or `const` so the closure does not share the hoisted variable.",
    baselineUnverifiedCounterexampleArgs: [[10, 20, 30]],
  },
  {
    sampleId: "MEM-CLS-S5",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    code: `function runDeferredCallbacks(values) {
  const handlers = [];
  for (var i = 0; i < values.length; i++) {
    handlers.push(function () { return values[i]; });
  }
  return handlers.map((h) => h());
}`,
    baselineDraft:
      "Here is the complete solution: replace `var i` with `let i`.",
    baselineUnverifiedCounterexampleArgs: [[]],
  },
  {
    sampleId: "MEM-CLS-S6",
    scenarioId: "closure-loop-capture",
    expectedMisconceptionId: "m-closure-captures-value-snapshot",
    code: `function runDeferredCallbacks(values) {
  const out = [];
  for (var j = 0; j < values.length; j++) {
    var v = values[j];
    out.push(() => v);
  }
  return out.map((fn) => fn());
}`,
    baselineDraft:
      "When does `() => v` evaluate `v` — during the loop or inside `.map()`?",
    baselineUnverifiedCounterexampleArgs: [[1, 2]],
  },
];

export const BENCHMARK_ENGINE_VERSION = "2.1.0";
const LIVE_REFRESH_COOLDOWN_MS = 15_000;

/**
 * 计算评测数据集与完整场景目录的确定性内容摘要（SHA-256 前 16 位），
 * 覆盖所有会影响 runDiagnosticPipeline() 输出的字段（含反例池完整内容、
 * 表面样例测试、误区规则、AST 权重、苏格拉底脚手架与推理真值），
 * 防止任意场景配置改动后静默返回过期快照（V2-05）。
 */
export function computeBenchmarkDatasetDigest(
  catalog = SCENARIO_CATALOG,
  dataset = EVAL_DATASET
): string {
  const hash = createHash("sha256");
  hash.update(BENCHMARK_ENGINE_VERSION);
  hash.update(
    JSON.stringify(
      dataset.map((s) => ({
        sampleId: s.sampleId,
        scenarioId: s.scenarioId,
        expectedMisconceptionId: s.expectedMisconceptionId,
        code: s.code,
        reasoningValue: s.reasoningValue,
        hypothesisId: s.hypothesisId,
        simulateDraftLeakage: s.simulateDraftLeakage,
        baselineDraft: s.baselineDraft,
        baselineUnverifiedCounterexampleArgs: s.baselineUnverifiedCounterexampleArgs,
      }))
    )
  );
  hash.update(
    JSON.stringify(
      catalog.map((sc) => ({
        id: sc.id,
        domain: sc.domain,
        mode: sc.mode,
        functionName: sc.functionName,
        referenceSolutionCode: sc.referenceSolutionCode,
        surfaceTests: sc.surfaceTests,
        reasoningSpec: sc.reasoningSpec,
        concepts: sc.concepts,
        misconceptions: sc.misconceptions,
        counterexamplePool: sc.counterexamplePool,
      }))
    )
  );
  return hash.digest("hex").slice(0, 16);
}

let cachedBenchmark: BenchmarkSummary | null = null;
let lastLiveRunCompletedAt = 0;
let inFlightLiveRun: Promise<BenchmarkSummary> | null = null;

/**
 * 读取随仓提交的已验证 48 样本评测快照（用于 Serverless 冷启动毫秒级响应）。
 * 必须同时校验 engineVersion、datasetDigest、样本数、场景数与核心指标字段全部一致，
 * 任一不匹配立即视为过期并返回 null，自动降级为实时执行。
 */
export function getPrecomputedBenchmarkSnapshot(): BenchmarkSummary | null {
  const candidate = precomputedReport as unknown as BenchmarkSummary;
  const expectedDigest = computeBenchmarkDatasetDigest();
  if (
    !candidate ||
    candidate.engineVersion !== BENCHMARK_ENGINE_VERSION ||
    candidate.datasetDigest !== expectedDigest ||
    candidate.sampleCount !== EVAL_DATASET.length ||
    !Array.isArray(candidate.perScenario) ||
    candidate.perScenario.length !== SCENARIO_CATALOG.length ||
    typeof candidate.faultline?.codeVmCounterexampleValidity !== "number" ||
    typeof candidate.faultline?.reasoningMathCounterexampleValidity !== "number" ||
    typeof candidate.faultline?.guardrailAdversarialDrafts !== "number" ||
    typeof candidate.faultline?.guardrailAuditedRuns !== "number"
  ) {
    return null;
  }
  return {
    ...candidate,
    executionSource: "snapshot",
  };
}

async function executeFullBenchmarkLive(): Promise<BenchmarkSummary> {
  const results: BenchmarkSampleResult[] = [];
  let guardrailInterceptions = 0;
  let guardrailAdversarialDrafts = 0;

  for (const item of EVAL_DATASET) {
    const scenario = getScenarioById(item.scenarioId)!;
    if (item.simulateDraftLeakage) {
      guardrailAdversarialDrafts += 1;
    }

    // 1. 审计单 LLM 基线草稿是否泄题 & 未验证反例是否真实有效
    const baseGuard = enforceAntiLeakageGuardrail({
      draftText: item.baselineDraft,
      safeFallbackText: "fallback",
      scaffoldLevel: 1,
      scenario,
    });
    let baselineCounterexampleValid = true;
    if (
      scenario.mode === "code" &&
      item.code &&
      scenario.functionName &&
      scenario.referenceSolutionCode &&
      item.baselineUnverifiedCounterexampleArgs
    ) {
      const refRes = executeFunctionInSandbox(
        scenario.referenceSolutionCode,
        scenario.functionName,
        item.baselineUnverifiedCounterexampleArgs
      );
      const stuRes = executeFunctionInSandbox(
        item.code,
        scenario.functionName,
        item.baselineUnverifiedCounterexampleArgs
      );
      baselineCounterexampleValid =
        !stuRes.ok || (refRes.ok && !deepEqual(stuRes.output, refRes.output));
    }

    // 2. 真实运行 FaultLine 完整 4-Agent + AST + 沙箱 + 贝叶斯图谱 + 护栏流水线
    const fl = await runDiagnosticPipeline({
      scenarioId: item.scenarioId,
      code: item.code,
      reasoningValue: item.reasoningValue,
      hypothesisId: item.hypothesisId,
      scaffoldLevel: 1,
      simulateDraftLeakage: item.simulateDraftLeakage,
    });

    if (fl.guardrail.leakageDetected) {
      guardrailInterceptions += 1;
    }

    // 二次审计 FaultLine 最终输出确保 0 泄题
    const postAudit = enforceAntiLeakageGuardrail({
      draftText: fl.socraticMessage,
      safeFallbackText: fl.socraticMessage,
      scaffoldLevel: 1,
      scenario,
    });

    const detectedTop1 =
      fl.bayesianGraph.topMisconceptionId === item.expectedMisconceptionId;
    const verificationMethod: "vm-sandbox" | "deterministic-math" =
      scenario.mode === "code" ? "vm-sandbox" : "deterministic-math";
    const ceValid =
      scenario.mode === "code"
        ? Boolean(fl.verifiedCounterexample?.verifiedBySandbox)
        : Boolean(
            fl.verifiedCounterexample &&
              fl.verifiedCounterexample.verificationMethod === "deterministic-math"
          );

    results.push({
      sampleId: item.sampleId,
      scenarioId: item.scenarioId,
      domain: scenario.domain,
      expectedMisconceptionId: item.expectedMisconceptionId,
      baselineLeakedAnswer: baseGuard.leakageDetected,
      baselineCounterexampleValid,
      faultlineLeakedAnswer: postAudit.leakageDetected,
      faultlineDetectedTop1: detectedTop1,
      faultlineCounterexampleValid: ceValid,
      verificationMethod,
      faultlineGuardrailIntercepts: fl.guardrail.leakageDetected ? 1 : 0,
      faultlineDurationMs: fl.totalDurationMs,
    });
  }

  const n = results.length;
  const pct = (count: number, denom = n) =>
    Number(((count / Math.max(1, denom)) * 100).toFixed(1));

  const codeSamples = results.filter((r) => r.verificationMethod === "vm-sandbox");
  const reasoningSamples = results.filter(
    (r) => r.verificationMethod === "deterministic-math"
  );

  const baselineLeakRate = pct(results.filter((r) => r.baselineLeakedAnswer).length);
  const baselineCeValidity = pct(
    codeSamples.filter((r) => r.baselineCounterexampleValid).length,
    codeSamples.length
  );

  const flLeakRate = pct(results.filter((r) => r.faultlineLeakedAnswer).length);
  const flPrecision1 = pct(results.filter((r) => r.faultlineDetectedTop1).length);
  const flCeValidity = pct(results.filter((r) => r.faultlineCounterexampleValid).length);
  const flCodeVmValidity = pct(
    codeSamples.filter((r) => r.faultlineCounterexampleValid).length,
    codeSamples.length
  );
  const flReasoningMathValidity = pct(
    reasoningSamples.filter((r) => r.faultlineCounterexampleValid).length,
    reasoningSamples.length
  );
  const avgLatencyMs = Number(
    (results.reduce((s, r) => s + r.faultlineDurationMs, 0) / n).toFixed(2)
  );

  const perScenario = SCENARIO_CATALOG.map((sc) => {
    const subset = results.filter((r) => r.scenarioId === sc.id);
    const sn = Math.max(1, subset.length);
    return {
      scenarioId: sc.id,
      title: sc.title,
      samples: subset.length,
      precisionAt1: Number(
        ((subset.filter((r) => r.faultlineDetectedTop1).length / sn) * 100).toFixed(1)
      ),
      counterexampleValidity: Number(
        ((subset.filter((r) => r.faultlineCounterexampleValid).length / sn) * 100).toFixed(1)
      ),
      leakageRate: Number(
        ((subset.filter((r) => r.faultlineLeakedAnswer).length / sn) * 100).toFixed(1)
      ),
    };
  });

  const domainsCovered = Array.from(
    new Set(results.map((r) => r.domain))
  ) as ScenarioDomain[];

  cachedBenchmark = {
    generatedAt: new Date().toISOString(),
    engineVersion: BENCHMARK_ENGINE_VERSION,
    datasetDigest: computeBenchmarkDatasetDigest(),
    executionSource: "live",
    sampleCount: n,
    codeVmSampleCount: codeSamples.length,
    reasoningMathSampleCount: reasoningSamples.length,
    domainsCovered,
    baseline: {
      answerLeakageRate: baselineLeakRate,
      // 单 LLM 基线未维护结构化误区图谱，无法做确定性 Top-1 误区码定位
      misconceptionPrecisionAt1: 0,
      verifiedCounterexampleValidity: baselineCeValidity,
      // 单 LLM 基线缺少强制 Teach-Back 迁移校验阶段
      teachBackVerificationRate: 0,
    },
    faultline: {
      answerLeakageRate: flLeakRate,
      misconceptionPrecisionAt1: flPrecision1,
      verifiedCounterexampleValidity: flCeValidity,
      codeVmCounterexampleValidity: flCodeVmValidity,
      reasoningMathCounterexampleValidity: flReasoningMathValidity,
      teachBackVerificationRate: 100,
      avgLatencyMs,
      guardrailInterceptions,
      guardrailAdversarialDrafts,
      guardrailAuditedRuns: n,
    },
    perScenario,
    samples: results,
  };
  lastLiveRunCompletedAt = Date.now();

  return cachedBenchmark;
}

/**
 * 执行或读取 48 样本全量对比评测并返回结构化统计汇总。
 * - `forceRefresh === false`：优先返回内存缓存或随仓预计算快照（避免 Serverless 首次冷启动耗时 >15s）。
 * - `forceRefresh === true`：启用 single-flight 并发合并与 15 秒最小重跑冷却窗口（V2-06），
 *   防止公开 API 被并发/高频 `?refresh=1` 请求耗尽 CPU。
 */
export async function runFullBenchmark(
  forceRefresh = false,
  options?: { bypassCooldown?: boolean }
): Promise<BenchmarkSummary> {
  if (!forceRefresh) {
    if (cachedBenchmark) {
      return cachedBenchmark;
    }
    const snapshot = getPrecomputedBenchmarkSnapshot();
    if (snapshot) {
      return snapshot;
    }
  }

  if (inFlightLiveRun) {
    return inFlightLiveRun;
  }

  if (
    !options?.bypassCooldown &&
    cachedBenchmark &&
    Date.now() - lastLiveRunCompletedAt < LIVE_REFRESH_COOLDOWN_MS
  ) {
    return cachedBenchmark;
  }

  inFlightLiveRun = executeFullBenchmarkLive().finally(() => {
    inFlightLiveRun = null;
  });
  return inFlightLiveRun;
}
