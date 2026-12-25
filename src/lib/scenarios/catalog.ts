import type { ScenarioSpec } from "@/lib/engine/types";

/**
 * FaultLine 六大跨学科诊断场景库
 * 覆盖算法思维、编程语言内存心智模型、概率贝叶斯直觉与因果统计素养。
 * 每个场景均特意构造了“表面样例全通过，但隐藏核心认知误区”的测试陷阱，
 * 直接呼应 ConstructEd 主题 "Build beyond the right answer"。
 */
export const SCENARIO_CATALOG: ScenarioSpec[] = [
  {
    id: "coin-change-greedy",
    title: "Greedy Coin Change Trap",
    subtitle: "When local optimality passes standard currencies yet fails globally",
    domain: "algorithms",
    mode: "code",
    difficulty: "Deceptive",
    estimatedMinutes: 6,
    illusionHook:
      "Passes 100% of U.S. coin tests ([1, 5, 10, 25]), convincing learners that greedy always yields the fewest coins.",
    learningObjective:
      "Distinguish canonical greedy-safe coin systems from general optimal-substructure DP problems.",
    prompt:
      "Write a function `minCoins(coins, amount)` that returns the minimum number of coins needed to make `amount` (or `-1` if impossible). Assume infinite supply of each coin denomination.",
    functionName: "minCoins",
    referenceSolutionCode: `function minCoins(coins, amount) {
  const dp = Array(amount + 1).fill(Infinity);
  dp[0] = 0;
  for (let a = 1; a <= amount; a++) {
    for (const c of coins) {
      if (a - c >= 0 && dp[a - c] + 1 < dp[a]) {
        dp[a] = dp[a - c] + 1;
      }
    }
  }
  return dp[amount] === Infinity ? -1 : dp[amount];
}`,
    codePresets: [
      {
        id: "greedy-descending",
        label: "Classic Greedy Bug (Passes All Surface Tests)",
        tag: "deceptive-bug",
        studentAssumption:
          "Always taking the largest coin that fits must minimize the total number of coins.",
        code: `function minCoins(coins, amount) {
  const sorted = [...coins].sort((a, b) => b - a);
  let remaining = amount;
  let count = 0;
  for (const coin of sorted) {
    while (remaining >= coin) {
      remaining -= coin;
      count += 1;
    }
  }
  return remaining === 0 ? count : -1;
}`,
      },
      {
        id: "greedy-no-fallback",
        label: "Greedy Dead-End (Returns -1 When Solvable)",
        tag: "alt-bug",
        studentAssumption:
          "If taking the largest denomination leaves an unmakeable remainder, then no valid combination exists.",
        code: `function minCoins(coins, amount) {
  const sorted = [...coins].sort((a, b) => b - a);
  let remaining = amount;
  let count = 0;
  for (const coin of sorted) {
    const take = Math.floor(remaining / coin);
    count += take;
    remaining -= take * coin;
  }
  return remaining === 0 ? count : -1;
}`,
      },
      {
        id: "dp-verified",
        label: "Dynamic Programming Fix (Verified Mastery)",
        tag: "fixed",
        studentAssumption:
          "Greedy fails when taking a large coin blocks a better combination of medium coins, so we evaluate all subproblems up to amount.",
        code: `function minCoins(coins, amount) {
  const dp = new Array(amount + 1).fill(Infinity);
  dp[0] = 0;
  for (let target = 1; target <= amount; target++) {
    for (const coin of coins) {
      if (coin > 0 && target >= coin) {
        dp[target] = Math.min(dp[target], dp[target - coin] + 1);
      }
    }
  }
  return dp[amount] === Infinity ? -1 : dp[amount];
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-us-1",
        label: "US Coins: amount = 30",
        args: [[1, 5, 10, 25], 30],
        expected: 2,
        whyDeceptive: "U.S. denominations are canonical, so greedy coincides with optimal DP.",
      },
      {
        id: "st-us-2",
        label: "US Coins: amount = 41",
        args: [[1, 5, 10, 25], 41],
        expected: 4,
        whyDeceptive: "25+10+5+1 is optimal both greedily and globally.",
      },
      {
        id: "st-us-3",
        label: "Binary Powers: [1, 2, 4], amount = 7",
        args: [[1, 2, 4], 7],
        expected: 3,
        whyDeceptive: "Powers of 2 always satisfy the greedy-choice property.",
      },
    ],
    concepts: [
      {
        id: "c-greedy-choice",
        label: "Greedy-Choice Property",
        description: "When a locally optimal pick guarantees a globally optimal completion.",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-substructure",
        label: "Optimal Substructure (DP)",
        description: "Combining optimal solutions of smaller subproblems without committing early.",
        prereqIds: ["c-greedy-choice"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-feasibility",
        label: "Feasibility & Backtracking",
        description: "Recognizing when a greedy dead-end hides a valid alternative path.",
        prereqIds: ["c-substructure"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-greedy-always-optimal",
        code: "ALG-GRD-01",
        name: "Local-to-Global Greedy Fallacy",
        shortLabel: "Greedy Overgeneralization",
        description:
          "Assumes choosing the largest coin first always yields the globally minimal count because it works on standard currency systems.",
        cognitiveRoot:
          "Overgeneralization from everyday canonical currencies (1, 5, 10, 25) to arbitrary optimization structures.",
        prior: 0.42,
        linkedConceptId: "c-greedy-choice",
        astSignals: [
          {
            signalId: "sort_descending",
            label: "Descending coin sort detected",
            likelihoodIfPresent: 0.88,
            likelihoodIfAbsent: 0.15,
          },
          {
            signalId: "greedy_subtraction_loop",
            label: "Single-pass largest-first subtraction/division loop",
            likelihoodIfPresent: 0.92,
            likelihoodIfAbsent: 0.12,
          },
          {
            signalId: "no_dp_table",
            label: "No subproblem memoization or DP state array",
            likelihoodIfPresent: 0.85,
            likelihoodIfAbsent: 0.18,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your code passed every standard U.S. coin test, yet the sandbox found a tiny 3-coin system where it returned more coins than necessary. Look closely at the first coin your loop commits to: what does that commitment prevent?",
          level2Confront:
            "On coins [1, 3, 4] and amount 6, taking 4 first leaves remainder 2 (forcing 4 + 1 + 1 = 3 coins). If you skip the largest coin completely, what combination reaches 6 in fewer coins?",
          level3Scaffold:
            "Instead of committing to one coin greedily, think of `best(target)` as the minimum over EVERY coin choice `c` of `1 + best(target - c)`. How could you store `best(0..amount)` so no intermediate choice locks out a better global path?",
        },
        teachBack: {
          prompt:
            "Apprentice Kai just solved a related interval/coin task using a greedy shortcut. Spot the exact flaw in Kai's reasoning and break Kai's code with a minimal counterexample.",
          apprenticeName: "Apprentice Kai",
          apprenticeClaim:
            "I fixed the coin bug! Now I sort coins descending and only fail if no coin fits. For any coin list containing 1, greedy still gives the fewest coins!",
          apprenticeCode: `function minCoins(coins, amount) {
  const desc = [...coins].sort((a, b) => b - a);
  let left = amount, used = 0;
  for (const c of desc) {
    used += Math.floor(left / c);
    left %= c;
  }
  return left === 0 ? used : -1;
}`,
          functionName: "minCoins",
          apprenticeFaultyRunnerId: "coin-greedy-apprentice",
          correctOptions: [
            "Having coin 1 only guarantees feasibility, NOT optimality — picking the largest coin can still force extra 1s instead of medium coins.",
          ],
          distractorOptions: [
            "Sorting coins descending causes an O(n^2) timeout for small inputs.",
            "Using the modulo operator (%) rounds negative numbers incorrectly here.",
            "Greedy is actually optimal whenever coin 1 is present.",
          ],
          sampleCounterexampleInput: "[[1, 3, 4], 6]",
          keyPrincipleKeywords: [
            "largest",
            "medium",
            "local",
            "global",
            "optimal",
            "subproblem",
            "3+3",
            "dp",
            "greedy",
          ],
          idealExplanation:
            "Coin 1 only guarantees a solution exists, not that the greedy pick is minimal. On [1,3,4] for 6, greedily taking 4 forces 4+1+1 (3 coins), whereas skipping 4 yields 3+3 (2 coins).",
        },
      },
      {
        id: "m-greedy-false-infeasible",
        code: "ALG-GRD-02",
        name: "Greedy Dead-End False Infeasibility",
        shortLabel: "False Impossible (-1)",
        description:
          "Concludes an amount is impossible (-1) merely because subtracting the largest denomination leaves an unmakeable remainder.",
        cognitiveRoot:
          "Conflating failure of one greedy decision path with non-existence of any valid path in the search space.",
        prior: 0.25,
        linkedConceptId: "c-feasibility",
        astSignals: [
          {
            signalId: "greedy_subtraction_loop",
            label: "Irreversible remainder reduction without backtracking",
            likelihoodIfPresent: 0.85,
            likelihoodIfAbsent: 0.2,
          },
          {
            signalId: "no_dp_table",
            label: "Missing state exploration across alternate denominations",
            likelihoodIfPresent: 0.8,
            likelihoodIfAbsent: 0.2,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your function returned `-1` (impossible), yet the sandbox confirmed a valid combination actually exists. Which single choice made the remainder unsolvable?",
          level2Confront:
            "For coins [2, 5] and amount 6, grabbing 5 first leaves remainder 1, which no coin can form. Does that mean 6 cannot be made from [2, 5]?",
          level3Scaffold:
            "A dead-end on one branch does not prove global infeasibility. Track whether each smaller total `0..amount` is reachable across all coin choices rather than committing irreversibly to the biggest coin.",
        },
        teachBack: {
          prompt:
            "Apprentice Kai insists `[2, 5]` cannot make `6` because `6 - 5 = 1`. Break Kai's function with a minimal counterexample and explain the flaw.",
          apprenticeName: "Apprentice Kai",
          apprenticeClaim:
            "If the largest coin fits once and the leftover cannot be paid, then the target is impossible!",
          apprenticeCode: `function minCoins(coins, amount) {
  const desc = [...coins].sort((a, b) => b - a);
  let left = amount, used = 0;
  for (const c of desc) {
    used += Math.floor(left / c);
    left %= c;
  }
  return left === 0 ? used : -1;
}`,
          functionName: "minCoins",
          apprenticeFaultyRunnerId: "coin-greedy-apprentice",
          correctOptions: [
            "An irreversible greedy pick can trap the remainder in a dead-end even when skipping the largest coin gives an exact solution.",
          ],
          distractorOptions: [
            "Modulo arithmetic fails on even targets.",
            "Coins must always include 1 for dynamic programming to work.",
          ],
          sampleCounterexampleInput: "[[2, 5], 6]",
          keyPrincipleKeywords: [
            "dead-end",
            "skip",
            "2+2+2",
            "backtrack",
            "possible",
            "remainder",
            "greedy",
          ],
          idealExplanation:
            "Taking 5 leaves remainder 1 (impossible), yet skipping 5 gives 2+2+2 = 6 (3 coins). Greedy irreversibly prunes valid branches.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-coin-134-6",
        label: "Non-canonical system: coins=[1, 3, 4], amount=6",
        args: [[1, 3, 4], 6],
        expected: 2,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-greedy-always-optimal",
        cognitiveConflictPrompt:
          "Your greedy rule took 4 + 1 + 1 (3 coins), yet 3 + 3 makes 6 in just 2 coins.",
        visualKind: "coin-stack",
      },
      {
        id: "ce-coin-25-6",
        label: "False dead-end: coins=[2, 5], amount=6",
        args: [[2, 5], 6],
        expected: 3,
        minimalityScore: 0.97,
        targetsMisconceptionId: "m-greedy-false-infeasible",
        cognitiveConflictPrompt:
          "Taking 5 trapped your remainder at 1 (returning -1), even though 2 + 2 + 2 = 6 cleanly.",
        visualKind: "coin-stack",
      },
      {
        id: "ce-coin-157-10",
        label: "Three-coin trap: coins=[1, 5, 7], amount=10",
        args: [[1, 5, 7], 10],
        expected: 2,
        minimalityScore: 0.9,
        targetsMisconceptionId: "m-greedy-always-optimal",
        cognitiveConflictPrompt:
          "Greedy chooses 7 + 1 + 1 + 1 (4 coins), missing 5 + 5 (2 coins).",
        visualKind: "coin-stack",
      },
      {
        id: "ce-coin-zero",
        label: "Zero target edge: coins=[2, 5], amount=0",
        args: [[2, 5], 0],
        expected: 0,
        minimalityScore: 0.82,
        targetsMisconceptionId: "m-greedy-false-infeasible",
        cognitiveConflictPrompt:
          "Making amount 0 requires 0 coins regardless of denominations.",
        visualKind: "coin-stack",
      },
    ],
  },

  {
    id: "binary-search-bounds",
    title: "Binary Search Loop Invariant Fault-Line",
    subtitle: "Off-by-one boundaries and non-shrinking intervals hidden behind normal tests",
    domain: "algorithms",
    mode: "code",
    difficulty: "Deceptive",
    estimatedMinutes: 6,
    illusionHook:
      "Works on every interior element of a sorted array, hiding subtle boundary omission or infinite-loop bugs on 1-element / rightmost targets.",
    learningObjective:
      "Maintain explicit closed-interval [left, right] vs half-open [left, right) invariants and integer midpoint truncation.",
    prompt:
      "Write `binarySearch(nums, target)` for a sorted ascending integer array `nums`. Return the index of `target`, or `-1` if absent.",
    functionName: "binarySearch",
    referenceSolutionCode: `function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
    codePresets: [
      {
        id: "bs-strict-lt",
        label: "Off-by-One `left < right` Bug (Passes Interior Tests)",
        tag: "deceptive-bug",
        studentAssumption:
          "Once left equals right the interval has length zero, so `while (left < right)` stops at the right time.",
        code: `function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
      },
      {
        id: "bs-float-mid",
        label: "Unfloored Midpoint Bug (`(left + right) / 2`)",
        tag: "alt-bug",
        studentAssumption:
          "Dividing `(left + right) / 2` gives the middle index just like in integer languages.",
        code: `function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left <= right) {
    const mid = (left + right) / 2;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
      },
      {
        id: "bs-fixed",
        label: "Invariant-Safe Closed Interval Fix",
        tag: "fixed",
        studentAssumption:
          "With closed interval [left, right], a single remaining candidate exists when left === right, so loop continues while left <= right.",
        code: `function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-bs-1",
        label: "Middle hit: [1, 3, 5, 7, 9], target=5",
        args: [[1, 3, 5, 7, 9], 5],
        expected: 2,
        whyDeceptive: "Hits immediately on the first midpoint (index 2), never testing convergence to left === right.",
      },
      {
        id: "st-bs-2",
        label: "Left interior hit: [1, 3, 5, 7, 9], target=1",
        args: [[1, 3, 5, 7, 9], 1],
        expected: 0,
        whyDeceptive: "Midpoints visit 2 then 0 while left=0 < right=1, hiding the termination flaw.",
      },
      {
        id: "st-bs-3",
        label: "Absent value: [1, 3, 5, 7, 9], target=4",
        args: [[1, 3, 5, 7, 9], 4],
        expected: -1,
        whyDeceptive: "Returning -1 masks premature loop exit.",
      },
    ],
    concepts: [
      {
        id: "c-loop-invariant",
        label: "Closed vs Half-Open Invariant",
        description: "Knowing whether `right` is included in the candidate set [left, right].",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-midpoint-arith",
        label: "Integer Midpoint & Shrinking",
        description: "Guaranteeing integer indexing and strict interval reduction every iteration.",
        prereqIds: ["c-loop-invariant"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-termination",
        label: "Single-Element Termination",
        description: "Checking the final surviving candidate when left === right.",
        prereqIds: ["c-midpoint-arith"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-bs-closed-strict-lt",
        code: "ALG-BS-01",
        name: "Closed-Interval Premature Exit (`left < right`)",
        shortLabel: "Off-by-One Termination",
        description:
          "Sets `right = nums.length - 1` (closed interval) but loops with `left < right`, abandoning the search when 1 unchecked element remains.",
        cognitiveRoot:
          "Mixing mental models between closed intervals [l, r] and half-open intervals [l, r).",
        prior: 0.45,
        linkedConceptId: "c-loop-invariant",
        astSignals: [
          {
            signalId: "bs_strict_lt_with_closed_right",
            label: "Closed right (`length - 1`) paired with strict `left < right` loop",
            likelihoodIfPresent: 0.94,
            likelihoodIfAbsent: 0.12,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your search passed all three 5-element tests, yet failed on the simplest possible 1-element array `[7]` looking for `7`. How many times did your `while` loop actually execute?",
          level2Confront:
            "When `left = 0` and `right = 0`, how many uninspected elements still live inside the closed interval `[left, right]`? What does `left < right` evaluate to?",
          level3Scaffold:
            "With `right = nums.length - 1`, `[left, right]` contains `right - left + 1` elements. The interval only becomes empty when `left > right`. Adjust the loop guard so a 1-element interval is still checked.",
        },
        teachBack: {
          prompt:
            "Apprentice Lin wrote a binary search with `right = nums.length - 1` and `while (left < right)`. Identify the invariant mismatch and trigger it with a minimal input.",
          apprenticeName: "Apprentice Lin",
          apprenticeClaim:
            "I initialized `right = nums.length - 1`, so when `left === right` we already checked everything — no need for `<=`!",
          apprenticeCode: `function binarySearch(nums, target) {
  let left = 0, right = nums.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
          functionName: "binarySearch",
          apprenticeFaultyRunnerId: "bs-strict-lt-apprentice",
          correctOptions: [
            "In a closed interval [left, right], left === right still holds 1 unchecked element, so `left < right` skips it.",
          ],
          distractorOptions: [
            "Math.floor rounds up when left === right.",
            "right = nums.length - 1 causes an out-of-bounds read on empty arrays.",
          ],
          sampleCounterexampleInput: "[[7], 7]",
          keyPrincipleKeywords: [
            "closed",
            "single",
            "unchecked",
            "left === right",
            "left <= right",
            "empty",
            "one element",
          ],
          idealExplanation:
            "In [left, right], when left === right there is still 1 unchecked element at index left. Exiting on `left < right` skips inputs like [[7], 7] or rightmost hits.",
        },
      },
      {
        id: "m-bs-unfloored-mid",
        code: "ALG-BS-02",
        name: "Floating-Point Index Assumption",
        shortLabel: "Unfloored Midpoint",
        description:
          "Computes `(left + right) / 2` without integer truncation, producing fractional indices like `1.5` where `nums[1.5]` is `undefined` in JavaScript.",
        cognitiveRoot:
          "Negative transfer from C++/Java integer division onto dynamically typed IEEE-754 numbers.",
        prior: 0.3,
        linkedConceptId: "c-midpoint-arith",
        astSignals: [
          {
            signalId: "unfloored_midpoint_division",
            label: "Midpoint division `(left + right) / 2` without Math.floor / bitshift",
            likelihoodIfPresent: 0.95,
            likelihoodIfAbsent: 0.08,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Notice that your code succeeds whenever `left + right` stays even (like `0 + 4`), yet breaks on `[2, 5]` searching for `2`. What exact value does `mid` hold on iteration 1?",
          level2Confront:
            "In JavaScript, `(0 + 1) / 2` evaluates to `0.5`, not `0`. What does `nums[0.5]` return, and how does `undefined < target` behave?",
          level3Scaffold:
            "Because JS numbers are floating-point, array midpoint division must explicitly truncate toward zero (e.g., `Math.floor`) to stay on valid integer indices.",
        },
        teachBack: {
          prompt:
            "Apprentice Lin assumed `(left + right) / 2` yields an integer index. Break Lin's search with a minimal 2-element array and explain why it silently fails.",
          apprenticeName: "Apprentice Lin",
          apprenticeClaim:
            "Dividing two indices by 2 always gives a valid array slot!",
          apprenticeCode: `function binarySearch(nums, target) {
  let left = 0, right = nums.length - 1;
  while (left <= right) {
    const mid = (left + right) / 2;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
          functionName: "binarySearch",
          apprenticeFaultyRunnerId: "bs-float-mid-apprentice",
          correctOptions: [
            "JavaScript division produces a floating-point number (0.5) when left + right is odd, making nums[mid] undefined.",
          ],
          distractorOptions: [
            "JavaScript arrays are 1-indexed.",
            "The loop runs in O(n) time instead of O(log n).",
          ],
          sampleCounterexampleInput: "[[2, 5], 2]",
          keyPrincipleKeywords: [
            "float",
            "0.5",
            "undefined",
            "floor",
            "integer",
            "odd",
          ],
          idealExplanation:
            "When left=0 and right=1, (0+1)/2 is 0.5, so nums[0.5] is undefined and comparisons break without integer truncation.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-bs-single",
        label: "Single-element array: nums=[7], target=7",
        args: [[7], 7],
        expected: 0,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-bs-closed-strict-lt",
        cognitiveConflictPrompt:
          "With left=0 and right=0, your loop terminated before checking the only element `7`.",
        visualKind: "binary-trace",
      },
      {
        id: "ce-bs-pair-left",
        label: "Two-element odd sum: nums=[2, 5], target=2",
        args: [[2, 5], 2],
        expected: 0,
        minimalityScore: 0.97,
        targetsMisconceptionId: "m-bs-unfloored-mid",
        cognitiveConflictPrompt:
          "On [2, 5], `(0 + 1) / 2 = 0.5`, turning `nums[mid]` into `undefined`.",
        visualKind: "binary-trace",
      },
      {
        id: "ce-bs-rightmost",
        label: "Rightmost boundary: nums=[1, 3, 5, 7, 9], target=9",
        args: [[1, 3, 5, 7, 9], 9],
        expected: 4,
        minimalityScore: 0.92,
        targetsMisconceptionId: "m-bs-closed-strict-lt",
        cognitiveConflictPrompt:
          "The pointers converged to `left=4, right=4`, then exited right before checking `nums[4] === 9`.",
        visualKind: "binary-trace",
      },
    ],
  },

  {
    id: "shared-reference-matrix",
    title: "Shared Reference Matrix Aliasing",
    subtitle: "Why `Array(r).fill(Array(c).fill(0))` silently corrupts every row at once",
    domain: "programming-models",
    mode: "code",
    difficulty: "Deceptive",
    estimatedMinutes: 5,
    illusionHook:
      "Reading dimensions or mutating a 1-row matrix passes every surface check, hiding the fact that all rows point to the exact same heap array.",
    learningObjective:
      "Distinguish value copying from object reference aliasing when allocating nested data structures.",
    prompt:
      "Write `createAndMarkGrid(rows, cols, r, c, val)` that creates a `rows x cols` zero-filled 2D grid, sets `grid[r][c] = val`, and returns the grid.",
    functionName: "createAndMarkGrid",
    referenceSolutionCode: `function createAndMarkGrid(rows, cols, r, c, val) {
  const grid = Array.from({ length: rows }, () => Array(cols).fill(0));
  grid[r][c] = val;
  return grid;
}`,
    codePresets: [
      {
        id: "matrix-fill-alias",
        label: "Nested `.fill()` Aliasing Bug (Passes 1-Row & Read Tests)",
        tag: "deceptive-bug",
        studentAssumption:
          "`Array(rows).fill(Array(cols).fill(0))` fills each row with its own fresh array of zeros.",
        code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const grid = Array(rows).fill(Array(cols).fill(0));
  grid[r][c] = val;
  return grid;
}`,
      },
      {
        id: "matrix-fixed",
        label: "Fresh Per-Row Allocation Fix",
        tag: "fixed",
        studentAssumption:
          "Each row must be allocated by a separate callback invocation so rows do not share a heap reference.",
        code: `function createAndMarkGrid(rows, cols, r, c, val) {
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(0));
  grid[r][c] = val;
  return grid;
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-mat-1",
        label: "Single-row write: 1x3 grid, mark (0,1)=9",
        args: [1, 3, 0, 1, 9],
        expected: [[0, 9, 0]],
        whyDeceptive: "With only 1 row, shared reference aliasing cannot be observed.",
      },
      {
        id: "st-mat-2",
        label: "Zero write: 2x2 grid, mark (0,0)=0",
        args: [2, 2, 0, 0, 0],
        expected: [
          [0, 0],
          [0, 0],
        ],
        whyDeceptive: "Writing the same default value 0 conceals cross-row mutation.",
      },
    ],
    concepts: [
      {
        id: "c-eval-order",
        label: "Argument Evaluation Order",
        description: "Function arguments like `Array(cols).fill(0)` evaluate ONCE before `.fill()` runs.",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-ref-aliasing",
        label: "Heap Reference Aliasing",
        description: "Multiple outer slots storing pointers to one shared mutable array object.",
        prereqIds: ["c-eval-order"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-independent-alloc",
        label: "Per-Slot Factory Allocation",
        description: "Using a factory callback (`Array.from` or loop) to allocate distinct row instances.",
        prereqIds: ["c-ref-aliasing"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-fill-evaluates-per-slot",
        code: "MEM-REF-01",
        name: "Per-Slot Re-Evaluation Illusion in `.fill()`",
        shortLabel: "Shared Reference Aliasing",
        description:
          "Believes `Array(rows).fill(expr)` re-executes `expr` for every row instead of copying a single object reference into every slot.",
        cognitiveRoot:
          "Confusing eager argument evaluation + pointer copying with lazy factory invocation.",
        prior: 0.55,
        linkedConceptId: "c-ref-aliasing",
        astSignals: [
          {
            signalId: "array_fill_object_literal_or_array",
            label: "`.fill(...)` called with an Array/Object expression (shared heap pointer)",
            likelihoodIfPresent: 0.96,
            likelihoodIfAbsent: 0.06,
          },
        ],
        socraticLadder: {
          level1Observe:
            "You mutated only `grid[0][0] = 1`, yet `grid[1][0]` mysteriously turned into `1` as well. Why did an assignment to row 0 alter row 1?",
          level2Confront:
            "How many times does JavaScript execute the inner expression `Array(cols).fill(0)` before passing it into the outer `.fill(...)`? What is `grid[0] === grid[1]`?",
          level3Scaffold:
            "Because the inner array is created only once, every row points to the exact same object in memory. How can you invoke row creation separately for each row index?",
        },
        teachBack: {
          prompt:
            "Apprentice Nova tried to initialize a 2D DP table with `const row = Array(cols).fill(0); const grid = Array(rows).fill(row);`. Catch the bug and break it with a minimal grid.",
          apprenticeName: "Apprentice Nova",
          apprenticeClaim:
            "Extracting `row` into a variable makes it cleaner, and `.fill(row)` copies the numbers into each row!",
          apprenticeCode: `function createAndMarkGrid(rows, cols, r, c, val) {
  const row = Array(cols).fill(0);
  const grid = Array(rows).fill(row);
  grid[r][c] = val;
  return grid;
}`,
          functionName: "createAndMarkGrid",
          apprenticeFaultyRunnerId: "matrix-alias-apprentice",
          correctOptions: [
            "`.fill(row)` copies the reference pointer to the same single array object into every row, not deep copies of its numbers.",
          ],
          distractorOptions: [
            "const variables cannot be mutated inside arrays.",
            "Array(rows) creates sparse empty slots that ignore `.fill()`.",
          ],
          sampleCounterexampleInput: "[2, 2, 0, 0, 1]",
          keyPrincipleKeywords: [
            "reference",
            "pointer",
            "same",
            "shared",
            "alias",
            "copy",
            "heap",
            "memory",
          ],
          idealExplanation:
            "`.fill(row)` copies the reference to the exact same array object into every row, so mutating grid[0][0] = 1 simultaneously mutates grid[1][0] to 1.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-mat-2x2",
        label: "Minimal 2x2 grid: mark (0,0) = 1",
        args: [2, 2, 0, 0, 1],
        expected: [
          [1, 0],
          [0, 0],
        ],
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-fill-evaluates-per-slot",
        cognitiveConflictPrompt:
          "Setting grid[0][0] = 1 also mutated grid[1][0] to 1 because grid[0] === grid[1] share one memory address.",
        visualKind: "memory-alias",
      },
      {
        id: "ce-mat-2x1",
        label: "Minimal 2x1 column: mark (1,0) = 5",
        args: [2, 1, 1, 0, 5],
        expected: [[0], [5]],
        minimalityScore: 0.96,
        targetsMisconceptionId: "m-fill-evaluates-per-slot",
        cognitiveConflictPrompt:
          "Even on a 2x1 grid, writing row 1 overwrote row 0 because both indices point to the same array.",
        visualKind: "memory-alias",
      },
    ],
  },

  {
    id: "recursion-fast-power",
    title: "Recursion Odd-Branch & Negative-Exponent Collapse",
    subtitle: "Fast exponentiation that works on powers of 2 yet silently miscomputes odd or negative exponents",
    domain: "algorithms",
    mode: "code",
    difficulty: "Intermediate",
    estimatedMinutes: 5,
    illusionHook:
      "Passes every power-of-2 exponent (2^0, 2^2, 2^4, 2^8), masking dropped odd factors or infinite recursion on negative exponents.",
    learningObjective:
      "Verify complete recursive case partitioning (base case, even, odd, negative) and strict convergence toward the base case.",
    prompt:
      "Write `fastPow(x, n)` to compute `x^n` for any number `x` and integer `n` (including `0`, odd, and negative integers). Round to 6 decimal places if fractional.",
    functionName: "fastPow",
    referenceSolutionCode: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n < 0) return Number((1 / fastPow(x, -n)).toFixed(6));
  const half = fastPow(x, Math.floor(n / 2));
  const res = n % 2 === 0 ? half * half : half * half * x;
  return Number(res.toFixed(6));
}`,
    codePresets: [
      {
        id: "pow-odd-drop",
        label: "Missing Odd Factor Bug (Passes All Even Powers)",
        tag: "deceptive-bug",
        studentAssumption:
          "Dividing n by 2 recursively and squaring `half * half` covers all exponents once we reach n === 1.",
        code: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n === 1) return x;
  const half = fastPow(x, Math.floor(n / 2));
  return half * half;
}`,
      },
      {
        id: "pow-neg-recurse",
        label: "Missing Negative Guard (Infinite Stack Collapse)",
        tag: "alt-bug",
        studentAssumption:
          "Since `Math.floor(n / 2)` keeps halving n, it will eventually reach 0 even for negative n.",
        code: `function fastPow(x, n) {
  if (n === 0) return 1;
  const half = fastPow(x, Math.floor(n / 2));
  return n % 2 === 0 ? half * half : half * half * x;
}`,
      },
      {
        id: "pow-fixed",
        label: "Complete Partitioned Recursion Fix",
        tag: "fixed",
        studentAssumption:
          "Handle n < 0 via reciprocal, n === 0 as base case, and multiply by extra x whenever n is odd.",
        code: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n < 0) return Number((1 / fastPow(x, -n)).toFixed(6));
  const half = fastPow(x, Math.floor(n / 2));
  const res = n % 2 === 0 ? half * half : half * half * x;
  return Number(res.toFixed(6));
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-pow-1",
        label: "Base case: 5^0 = 1",
        args: [5, 0],
        expected: 1,
        whyDeceptive: "Immediately hits base case without testing recursive step.",
      },
      {
        id: "st-pow-2",
        label: "Power-of-2 exponent: 2^4 = 16",
        args: [2, 4],
        expected: 16,
        whyDeceptive: "Every halving (4 -> 2 -> 1) stays even until n=1, hiding missing odd-branch handling.",
      },
      {
        id: "st-pow-3",
        label: "Power-of-2 exponent: 3^2 = 9",
        args: [3, 2],
        expected: 9,
        whyDeceptive: "Even exponent hides both odd-factor loss and negative non-termination.",
      },
    ],
    concepts: [
      {
        id: "c-parity-partition",
        label: "Parity Decomposition (2k vs 2k+1)",
        description: "Preserving the remainder factor when integer division truncates odd exponents.",
        prereqIds: [],
        position: { x: 40, y: 60 },
      },
      {
        id: "c-domain-convergence",
        label: "Domain Convergence & Base Cases",
        description: "Ensuring negative inputs strictly converge toward n = 0 rather than looping at -1.",
        prereqIds: ["c-parity-partition"],
        position: { x: 380, y: 60 },
      },
    ],
    misconceptions: [
      {
        id: "m-pow-odd-truncation",
        code: "REC-PAR-01",
        name: "Silent Odd-Exponent Remainder Loss",
        shortLabel: "Dropped Odd Factor",
        description:
          "Uses `Math.floor(n / 2)` without compensating for the dropped `+1` exponent when `n` is odd.",
        cognitiveRoot:
          "Testing only powers of 2 where halving never loses a remainder bit.",
        prior: 0.48,
        linkedConceptId: "c-parity-partition",
        astSignals: [
          {
            signalId: "recursion_missing_parity_check",
            label: "Recursive halving without modulo/parity check (`n % 2`)",
            likelihoodIfPresent: 0.93,
            likelihoodIfAbsent: 0.1,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your function computed `2^4 = 16` accurately, yet returned `4` for `2^3`. Look at what `Math.floor(3 / 2)` passed down to the recursive call.",
          level2Confront:
            "Since `3 = 2 * 1 + 1`, squaring `fastPow(2, 1)` only gives `2^(2*1) = 4`. Where did the remaining `+1` in the exponent go?",
          level3Scaffold:
            "Split the combine step by parity: if `n` is even return `half * half`; if `n` is odd, multiply by one extra factor of `x`.",
        },
        teachBack: {
          prompt:
            "Apprentice Sol dropped the odd check in `fastPow`. Identify the algebraic loss and submit a minimal odd exponent to break Sol's function.",
          apprenticeName: "Apprentice Sol",
          apprenticeClaim:
            "Flooring `n / 2` still halves the problem cleanly, so `half * half` always rebuilds `x^n`!",
          apprenticeCode: `function fastPow(x, n) {
  if (n === 0) return 1;
  if (n === 1) return x;
  const half = fastPow(x, Math.floor(n / 2));
  return half * half;
}`,
          functionName: "fastPow",
          apprenticeFaultyRunnerId: "pow-odd-apprentice",
          correctOptions: [
            "Flooring an odd n=2k+1 discards 1 power of x, so squaring half gives x^(2k) instead of x^(2k+1).",
          ],
          distractorOptions: [
            "Base case n === 1 should return 0 instead of x.",
            "Recursion cannot multiply floating-point numbers.",
          ],
          sampleCounterexampleInput: "[2, 3]",
          keyPrincipleKeywords: [
            "odd",
            "remainder",
            "floor",
            "extra",
            "2k+1",
            "parity",
            "multiply",
          ],
          idealExplanation:
            "For odd n=3, floor(3/2)=1, so half*half yields x^2 instead of x^3 because the +1 exponent was discarded.",
        },
      },
      {
        id: "m-pow-negative-trap",
        code: "REC-NEG-02",
        name: "Floor-Division Negative Fixed-Point Trap",
        shortLabel: "Negative Recursion Loop",
        description:
          "Assumes `Math.floor(n / 2)` always moves negative integers toward `0`, overlooking that `Math.floor(-1 / 2) === -1` causes infinite stack overflow.",
        cognitiveRoot:
          "Assuming division by 2 shrinks magnitude toward zero symmetrically for positive and negative numbers.",
        prior: 0.35,
        linkedConceptId: "c-domain-convergence",
        astSignals: [
          {
            signalId: "recursion_missing_negative_guard",
            label: "Recursive halving lacks `n < 0` guard",
            likelihoodIfPresent: 0.89,
            likelihoodIfAbsent: 0.14,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your code handled positive odd and even powers, yet crashed with a stack overflow on `2^-1`. Trace `Math.floor(-1 / 2)`.",
          level2Confront:
            "What is `Math.floor(-0.5)`? Because floor rounds toward `-Infinity`, `-1` maps right back to `-1` forever!",
          level3Scaffold:
            "Handle `n < 0` explicitly at the top of the function by transforming `x^n` into `1 / fastPow(x, -n)` so recursion always operates on non-negative exponents.",
        },
        teachBack: {
          prompt:
            "Apprentice Sol forgot negative exponents and assumed `Math.floor(n / 2)` reaches `0`. Break Sol's code with the smallest negative exponent.",
          apprenticeName: "Apprentice Sol",
          apprenticeClaim:
            "Halving any integer eventually hits 0, even negative ones!",
          apprenticeCode: `function fastPow(x, n) {
  if (n === 0) return 1;
  const half = fastPow(x, Math.floor(n / 2));
  return n % 2 === 0 ? half * half : half * half * x;
}`,
          functionName: "fastPow",
          apprenticeFaultyRunnerId: "pow-neg-apprentice",
          correctOptions: [
            "Math.floor(-1 / 2) equals -1 (floor rounds toward negative infinity), causing infinite recursion unless n < 0 is inverted first.",
          ],
          distractorOptions: [
            "Negative exponents cannot be represented in IEEE-754 numbers.",
            "n % 2 throws an exception on negative numbers.",
          ],
          sampleCounterexampleInput: "[2, -1]",
          keyPrincipleKeywords: [
            "floor",
            "-1",
            "infinite",
            "negative",
            "reciprocal",
            "stack",
          ],
          idealExplanation:
            "Math.floor(-1/2) evaluates to -1, creating a fixed point that never reaches 0. Negative exponents must be converted to 1 / fastPow(x, -n).",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-pow-2-3",
        label: "Smallest odd composite: fastPow(2, 3)",
        args: [2, 3],
        expected: 8,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-pow-odd-truncation",
        cognitiveConflictPrompt:
          "2^3 should be 8, but dropping the odd factor returned 2^2 = 4.",
        visualKind: "recursion-stack",
      },
      {
        id: "ce-pow-2-neg1",
        label: "Negative fixed-point: fastPow(2, -1)",
        args: [2, -1],
        expected: 0.5,
        minimalityScore: 0.98,
        targetsMisconceptionId: "m-pow-negative-trap",
        cognitiveConflictPrompt:
          "Math.floor(-1 / 2) === -1 trapped the recursion in an infinite call stack.",
        visualKind: "recursion-stack",
      },
    ],
  },

  {
    id: "base-rate-neglect",
    title: "Medical Test Base-Rate Paradox",
    subtitle: "Why a 99% accurate test can still be wrong over 90% of the time when a disease is rare",
    domain: "probability",
    mode: "reasoning",
    difficulty: "Deceptive",
    estimatedMinutes: 5,
    illusionHook:
      "Over 80% of university students — and many doctors — intuitively answer ~99%, confusing P(Positive | Disease) with P(Disease | Positive).",
    learningObjective:
      "Invert conditional probabilities using natural frequencies and prior base rates (Bayes' Theorem).",
    prompt:
      "A rare disease affects 0.1% (1 in 1,000) of the population. A screening test has 99% sensitivity (detects 99% of sick people) and 99% specificity (only 1% false-positive rate on healthy people). If a randomly screened person tests POSITIVE, what is the probability (%) that they actually have the disease?",
    reasoningSpec: {
      questionMetricLabel: "Estimated P(Disease | Positive Test)",
      unit: "%",
      intuitiveWrongDefault: 99,
      trueAnswer: 9.02,
      tolerance: 1.5,
      hypothesisChoices: [
        {
          id: "hyp-inverse-fallacy",
          label: "The test is 99% accurate, so a positive result means ~99% chance of disease.",
          targetsMisconceptionId: "m-base-rate-neglect",
        },
        {
          id: "hyp-split-difference",
          label: "It is rare, so maybe cut the 99% roughly in half to ~50%.",
          targetsMisconceptionId: "m-proportional-anchor",
        },
        {
          id: "hyp-natural-freq",
          label: "Out of 10,000 people, ~10 sick test positive vs ~100 healthy false positives -> ~9%.",
          targetsMisconceptionId: null,
        },
      ],
      reasoningPresets: [
        {
          id: "preset-99",
          label: "Intuitive Trap (99%)",
          value: 99,
          hypothesisId: "hyp-inverse-fallacy",
          explanation:
            "If the test is 99% accurate, testing positive means there is a 99% chance I have the disease.",
        },
        {
          id: "preset-50",
          label: "Anchored Compromise (50%)",
          value: 50,
          hypothesisId: "hyp-split-difference",
          explanation:
            "Since the disease is rare it can't be 99%, probably around 50/50.",
        },
        {
          id: "preset-bayes",
          label: "Bayesian Natural Frequency (9.0%)",
          value: 9.0,
          hypothesisId: "hyp-natural-freq",
          explanation:
            "Among 10,000 people, 10 are sick (~10 true positives) while 9,990 are healthy (~100 false positives), so 10 / 110 ≈ 9.0%.",
        },
      ],
    },
    concepts: [
      {
        id: "c-cond-direction",
        label: "Conditional Directionality",
        description: "Distinguishing P(Positive | Disease) from its inverse P(Disease | Positive).",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-base-rate",
        label: "Prior Base-Rate Weighting",
        description: "Accounting for the sheer size of the healthy population generating false positives.",
        prereqIds: ["c-cond-direction"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-natural-freq",
        label: "Natural Frequency Verification",
        description: "Mapping probabilities onto a concrete 10,000-person cohort to verify Bayes' rule.",
        prereqIds: ["c-base-rate"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-base-rate-neglect",
        code: "PROB-BAY-01",
        name: "Prosecutor's Fallacy / Base-Rate Neglect",
        shortLabel: "Inverse Probability Confusion",
        description:
          "Equates test accuracy P(Positive | Disease) = 99% with posterior risk P(Disease | Positive), completely ignoring the 0.1% prevalence.",
        cognitiveRoot:
          "Representativeness heuristic overrides low prior probabilities when presented as abstract percentages.",
        prior: 0.58,
        linkedConceptId: "c-base-rate",
        astSignals: [],
        socraticLadder: {
          level1Observe:
            "Instead of abstract percentages, test your intuition on a real town of 10,000 residents. How many people in that town are actually sick vs healthy?",
          level2Confront:
            "In that 10,000-person cohort, 10 people are sick (almost all 10 test positive), while 9,990 are healthy — and 1% of 9,990 is ~100 FALSE positives! Look at the positive pool: 10 sick vs 100 healthy.",
          level3Scaffold:
            "Compute `True Positives / (True Positives + False Positives)` = `9.9 / (9.9 + 99.9)`. Why does a tiny 1% false-positive rate overwhelm a 99% accurate test here?",
        },
        teachBack: {
          prompt:
            "Apprentice Mira argues a 95% accurate fraud detector on 0.5% fraudulent transactions means 95% of flagged alerts are real fraud. Refute Mira with a concrete 10,000-transaction counterexample.",
          apprenticeName: "Apprentice Mira",
          apprenticeClaim:
            "Our AI fraud model is 95% accurate (5% false positive rate), so 95% of flagged alerts must be real fraud!",
          apprenticeFaultyRunnerId: "base-rate-apprentice",
          correctOptions: [
            "Out of 10,000 transactions, only ~50 are real fraud (~48 caught) while 9,950 legitimate ones trigger ~498 false alerts, so <10% of alerts are real fraud.",
          ],
          distractorOptions: [
            "Sensitivity and specificity always sum to 100%.",
            "Accuracy is undefined when prevalence is under 1%.",
          ],
          sampleCounterexampleInput: "prevalence=0.005, accuracy=0.95, population=10000",
          keyPrincipleKeywords: [
            "false positive",
            "base rate",
            "healthy",
            "legitimate",
            "10000",
            "498",
            "bayes",
            "prior",
            "rare",
          ],
          idealExplanation:
            "Because 99.5% of transactions are legitimate, a 5% false-positive rate generates ~498 false alarms vs only ~48 true catches, making P(Fraud | Alert) ≈ 8.7%, not 95%.",
        },
      },
      {
        id: "m-proportional-anchor",
        code: "PROB-BAY-02",
        name: "Heuristic Anchoring Without Cohort Accounting",
        shortLabel: "Under-Adjusted Prior",
        description:
          "Recognizes the answer must be lower than 99% but anchors near 50% instead of computing the true ratio of false positives to true positives.",
        cognitiveRoot:
          "Insufficient adjustment from a salient anchor (99%) without translating rates into counts.",
        prior: 0.28,
        linkedConceptId: "c-natural-freq",
        astSignals: [],
        socraticLadder: {
          level1Observe:
            "Good instinct noticing that rarity lowers the odds below 99%! Yet the deterministic 10,000-person simulation shows the real answer is much lower than your estimate. How many healthy people outnumber each sick person?",
          level2Confront:
            "Healthy people outnumber sick people 999-to-1. Even a 1% error on 9,990 healthy people creates ~100 false positives — ten times larger than the ~10 true positives!",
          level3Scaffold:
            "Divide the true positives (`9.9`) by all positives (`9.9 + 99.9`) to find the exact percentage around 9.0%.",
        },
        teachBack: {
          prompt:
            "Apprentice Mira compromised and guessed 50% for a 95%-accurate detector at 0.5% fraud prevalence. Prove with a concrete 10,000-item cohort why it is under 10%.",
          apprenticeName: "Apprentice Mira",
          apprenticeClaim:
            "Okay, not 95%, but a 95% model should still be right at least half the time (50%) when it raises an alert!",
          apprenticeFaultyRunnerId: "base-rate-apprentice",
          correctOptions: [
            "Out of 10,000 transactions, only ~50 are real fraud (~48 caught) while 9,950 legitimate ones trigger ~498 false alerts, so <10% of alerts are real fraud.",
          ],
          distractorOptions: [
            "50% is always the Bayesian lower bound.",
            "False positives cancel out when the cohort grows to 10,000.",
          ],
          sampleCounterexampleInput: "prevalence=0.005, accuracy=0.95, population=10000",
          keyPrincipleKeywords: [
            "false positive",
            "false alarm",
            "legitimate",
            "outnumber",
            "dwarf",
            "10000",
            "ratio",
            "prior",
            "base rate",
            "precision",
            "9%",
            "8.7",
          ],
          idealExplanation:
            "Even a small 5% false alarm rate applied to 9,950 legitimate items (~498 false alarms) dwarfs ~48 true fraud catches, yielding ~8.7% precision.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-bayes-10k",
        label: "10,000-Person Natural Frequency Cohort (0.1% prevalence, 99% test)",
        args: [{ population: 10000, prevalence: 0.001, sensitivity: 0.99, specificity: 0.99 }],
        expected: 9.02,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-base-rate-neglect",
        cognitiveConflictPrompt:
          "In 10,000 people, 100 healthy people test falsely positive vs only ~10 truly sick positives -> only 9.0% of positives are sick!",
        visualKind: "base-rate-grid",
      },
    ],
  },

  {
    id: "simpsons-paradox",
    title: "Simpson's Paradox in Clinical Trials",
    subtitle: "How Treatment B beats Treatment A in every subgroup yet loses in the pooled aggregate",
    domain: "causal-data",
    mode: "reasoning",
    difficulty: "Deceptive",
    estimatedMinutes: 5,
    illusionHook:
      "Aggregate recovery rate shows Treatment A (78%) > Treatment B (72%), tempting learners to prescribe the strictly worse treatment.",
    learningObjective:
      "Identify confounding variables and weighted-average reversals before making causal decisions from aggregated tables.",
    prompt:
      "A hospital compares two kidney-stone treatments across 700 patients. Overall recovery: Treatment A = 78.0% (273/350) vs Treatment B = 72.0% (252/350). Stratified by case severity: Mild cases -> A 87.0% (261/300) vs B 92.0% (46/50); Severe cases -> A 24.0% (12/50) vs B 68.7% (206/300). If Treatment B were assigned to A's patient mix (300 Mild, 50 Severe), what expected recovery rate (%) would Treatment B achieve?",
    reasoningSpec: {
      questionMetricLabel: "Expected Recovery Rate (%) if Treatment B is given to A's patient mix",
      unit: "%",
      intuitiveWrongDefault: 72,
      trueAnswer: 88.7,
      tolerance: 2.0,
      hypothesisChoices: [
        {
          id: "hyp-aggregate-wins",
          label: "Treatment A has 78% > 72% overall, so B would still average around 72%.",
          targetsMisconceptionId: "m-aggregate-blindness",
        },
        {
          id: "hyp-confounder-reweight",
          label: "Severity confounded the pool: B got 86% severe cases! Reweighted to A's mix, B achieves ~88.7% (> A's 78%).",
          targetsMisconceptionId: null,
        },
      ],
      reasoningPresets: [
        {
          id: "preset-agg",
          label: "Trust Pooled Average (72%)",
          value: 72,
          hypothesisId: "hyp-aggregate-wins",
          explanation:
            "Treatment A beat Treatment B 78% to 72% overall across 700 patients, so B averages 72%.",
        },
        {
          id: "preset-causal",
          label: "Confounder-Adjusted Estimate (88.7%)",
          value: 88.7,
          hypothesisId: "hyp-confounder-reweight",
          explanation:
            "Treatment B beats A in both Mild (92% vs 87%) and Severe (68.7% vs 24%). Under A's 300 Mild / 50 Severe mix, B gets (300*0.92 + 50*0.687)/350 = 88.7%.",
        },
      ],
    },
    concepts: [
      {
        id: "c-weighted-avg",
        label: "Subgroup Weight Disproportion",
        description: "Recognizing how unequal subgroup sizes skew a pooled arithmetic average.",
        prereqIds: [],
        position: { x: 40, y: 60 },
      },
      {
        id: "c-confounding",
        label: "Confounding Variable Control",
        description: "Stratifying by severity (the common cause of treatment choice and outcome).",
        prereqIds: ["c-weighted-avg"],
        position: { x: 380, y: 60 },
      },
    ],
    misconceptions: [
      {
        id: "m-aggregate-blindness",
        code: "DATA-SIMP-01",
        name: "Pooled-Aggregate Dominance Fallacy",
        shortLabel: "Simpson's Paradox Blindness",
        description:
          "Assumes a higher overall average implies superior performance in every subgroup, overlooking severe selection bias in group weights.",
        cognitiveRoot:
          "Treating unweighted intuition about group comparisons as invariant under confounding stratification.",
        prior: 0.62,
        linkedConceptId: "c-confounding",
        astSignals: [],
        socraticLadder: {
          level1Observe:
            "Treatment A has a higher overall rate (78% vs 72%), yet look at BOTH individual subgroups in the sandbox bars: who wins in Mild cases? Who wins in Severe cases?",
          level2Confront:
            "Treatment B beats A in Mild (92% vs 87%) AND crushes A in Severe (68.7% vs 24%)! How on earth did B end up with a lower total average? Count how many Severe cases each treatment received.",
          level3Scaffold:
            "B was given 300 Severe patients (and only 50 Mild), whereas A got 300 easy Mild patients. Reweight B's subgroup rates onto A's patient mix: `(300 * 92% + 50 * 68.7%) / 350`.",
        },
        teachBack: {
          prompt:
            "Apprentice Theo claims University Department X discriminates because total admit rate is lower for Group 1, without checking department application mix. Explain the paradox and supply a counterexample structure.",
          apprenticeName: "Apprentice Theo",
          apprenticeClaim:
            "If Group 1 has a lower overall acceptance rate across the university, it is mathematically impossible for Group 1 to have a higher rate in every single department!",
          apprenticeFaultyRunnerId: "simpson-apprentice",
          correctOptions: [
            "If Group 1 disproportionately applies to low-acceptance competitive departments, its pooled average drops even while beating Group 2 inside every department.",
          ],
          distractorOptions: [
            "Percentages cannot be averaged across more than 100 applicants.",
            "Simpson's Paradox only occurs when subgroup sample sizes are identical.",
          ],
          sampleCounterexampleInput:
            "Dept1(easy): G1 90%(9/10) > G2 85%(85/100); Dept2(hard): G1 30%(30/100) > G2 20%(2/10)",
          keyPrincipleKeywords: [
            "confound",
            "weight",
            "subgroup",
            "mix",
            "competitive",
            "proportion",
            "severity",
            "stratify",
          ],
          idealExplanation:
            "Unequal subgroup weights (a confounding variable like department competitiveness or case severity) can reverse the pooled average even when one group leads in every individual stratum.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-simpson-clinical",
        label: "Stratified 700-Patient Clinical Counterexample (Mild vs Severe)",
        args: [
          {
            treatmentA: { mildWins: 261, mildTotal: 300, severeWins: 12, severeTotal: 50 },
            treatmentB: { mildWins: 46, mildTotal: 50, severeWins: 206, severeTotal: 300 },
          },
        ],
        expected: 88.7,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-aggregate-blindness",
        cognitiveConflictPrompt:
          "Treatment B wins Mild (92% vs 87%) AND Severe (68.7% vs 24%), yet loses the pooled average (72% vs 78%) solely because B took 6x more Severe patients!",
        visualKind: "simpson-bars",
      },
    ],
  },

  {
    id: "float-equality",
    title: "IEEE-754 Floating-Point Equality",
    subtitle: "Why `0.1 + 0.2 === 0.3` silently fails after passing integer & half-dollar tests",
    domain: "programming-models",
    mode: "code",
    difficulty: "Deceptive",
    estimatedMinutes: 5,
    illusionHook:
      "Binary-exact fractions like `[0.5, 0.25] -> 0.75` and whole-dollar baskets pass 100% of surface tests, hiding base-2 representation drift on base-10 decimals.",
    learningObjective:
      "Recognize why IEEE-754 binary64 arithmetic requires epsilon tolerances or integer-cent scaling instead of strict `===`.",
    prompt:
      "Write `matchesBudget(prices, budget)` that sums an array of decimal item prices and returns `true` if the monetary total equals `budget` (within `1e-9` precision), else `false`.",
    functionName: "matchesBudget",
    referenceSolutionCode: `function matchesBudget(prices, budget) {
  let total = 0;
  for (const p of prices) {
    total += p;
  }
  return Math.abs(total - budget) < 1e-9;
}`,
    codePresets: [
      {
        id: "float-strict-eq-bug",
        label: "Direct `===` Bug (Passes Integer & 0.25/0.5 Tests)",
        tag: "deceptive-bug",
        studentAssumption:
          "Adding finite decimal numbers like 0.1 and 0.2 produces exact decimal 0.3, so `total === budget` is exact.",
        code: `function matchesBudget(prices, budget) {
  let total = 0;
  for (const p of prices) {
    total += p;
  }
  return total === budget;
}`,
      },
      {
        id: "float-reduce-bug",
        label: "`.reduce()` Direct `===` Variant",
        tag: "alt-bug",
        studentAssumption:
          "Using `Array.prototype.reduce` accumulates sums more accurately than a manual loop.",
        code: `function matchesBudget(prices, budget) {
  const sum = prices.reduce((acc, p) => acc + p, 0);
  return sum === budget;
}`,
      },
      {
        id: "float-epsilon-fix",
        label: "Epsilon Tolerance Fix",
        tag: "fixed",
        studentAssumption:
          "Compare floating-point totals with an epsilon tolerance (or scale to integer cents) because 0.1 is repeating in binary.",
        code: `function matchesBudget(prices, budget) {
  let total = 0;
  for (const p of prices) {
    total += p;
  }
  return Math.abs(total - budget) < 1e-9;
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-flt-1",
        label: "Whole dollars: [1, 2, 3], budget=6",
        args: [[1, 2, 3], 6],
        expected: true,
        whyDeceptive: "Small integers are represented with zero rounding error in IEEE-754.",
      },
      {
        id: "st-flt-2",
        label: "Binary-exact quarters: [0.5, 0.25], budget=0.75",
        args: [[0.5, 0.25], 0.75],
        expected: true,
        whyDeceptive: "0.5 = 2^-1 and 0.25 = 2^-2 terminate in base-2, masking base-10 rounding drift.",
      },
      {
        id: "st-flt-3",
        label: "Halves: [1.5, 2.5], budget=4",
        args: [[1.5, 2.5], 4],
        expected: true,
        whyDeceptive: "Powers of 1/2 stay exact in binary64, creating false confidence in `===`.",
      },
    ],
    concepts: [
      {
        id: "c-binary-fraction",
        label: "Binary64 Representation",
        description: "Numbers are stored in base-2 significands; 1/10 is an infinite repeating binary fraction.",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-ulp-drift",
        label: "Accumulated ULP Drift",
        description: "Small representation rounding errors compound across additions into observable deviation.",
        prereqIds: ["c-binary-fraction"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-tolerance-guard",
        label: "Epsilon / Integer Scaling",
        description: "Checking `Math.abs(a - b) < eps` or computing in integer cents.",
        prereqIds: ["c-ulp-drift"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-float-exact-equality",
        code: "NUM-FLT-01",
        name: "Base-10 Exactness Illusion in IEEE-754",
        shortLabel: "Strict Float `===` Trap",
        description:
          "Assumes terminating base-10 decimals (like 0.1, 0.2) are stored exactly in binary floating-point registers.",
        cognitiveRoot:
          "Projecting human base-10 arithmetic onto fixed-width 53-bit base-2 significands.",
        prior: 0.56,
        linkedConceptId: "c-ulp-drift",
        astSignals: [
          {
            signalId: "float_direct_strict_equality",
            label: "Direct `===` equality check on accumulated floating-point total",
            likelihoodIfPresent: 0.94,
            likelihoodIfAbsent: 0.08,
          },
          {
            signalId: "no_epsilon_or_integer_scaling",
            label: "No epsilon tolerance (`Math.abs`) or integer scaling guard",
            likelihoodIfPresent: 0.88,
            likelihoodIfAbsent: 0.14,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your code passed `[0.5, 0.25] -> 0.75`, yet returned `false` on `[0.1, 0.2] -> 0.3`. What exact raw value did JavaScript compute for `0.1 + 0.2`?",
          level2Confront:
            "Why are `0.5` (`1/2`) and `0.25` (`1/4`) exact in binary memory, while `0.1` (`1/10`) behaves like `1/3 = 0.3333...` in decimal?",
          level3Scaffold:
            "Because `0.1 + 0.2` produces `0.30000000000000004`, strict `===` fails on a tiny `5.55e-17` gap. How can you test whether two floating-point values are equal within a tolerance band?",
        },
        teachBack: {
          prompt:
            "Apprentice Mira rewrote the loop using `.reduce((acc, p) => acc + p, 0) === budget`, claiming functional `reduce` avoids floating-point bugs. Diagnose her mistake and submit a minimal failing basket.",
          apprenticeName: "Apprentice Mira",
          apprenticeClaim:
            "Loops accumulate rounding drift, so replacing the loop with `.reduce(...) === budget` guarantees exact decimal addition!",
          apprenticeCode: `function matchesBudget(prices, budget) {
  return prices.reduce((acc, p) => acc + p, 0) === budget;
}`,
          functionName: "matchesBudget",
          apprenticeFaultyRunnerId: "float-reduce-apprentice",
          correctOptions: [
            "`reduce` still performs the exact same IEEE-754 binary64 floating-point additions, so base-10 fractions like 0.1 + 0.2 still drift and fail `===`.",
          ],
          distractorOptions: [
            "`Array.prototype.reduce` always rounds intermediate values down to integers.",
            "The initial value `0` converts prices into strings.",
          ],
          sampleCounterexampleInput: "[[0.1, 0.2], 0.3]",
          keyPrincipleKeywords: [
            "binary",
            "ieee",
            "754",
            "epsilon",
            "tolerance",
            "precision",
            "cent",
            "round",
            "base-2",
            "drift",
          ],
          idealExplanation:
            "Both loops and reduce execute the exact same IEEE-754 binary64 addition where 0.1 and 0.2 are repeating binary fractions, so you must compare with an epsilon tolerance or integer cents instead of `===`.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-flt-01-02",
        label: "Classic 2-item decimal trap: prices=[0.1, 0.2], budget=0.3",
        args: [[0.1, 0.2], 0.3],
        expected: true,
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-float-exact-equality",
        cognitiveConflictPrompt:
          "In IEEE-754 binary64, `0.1 + 0.2` evaluates to `0.30000000000000004`, so `total === 0.3` silently returns `false`!",
        visualKind: "float-precision",
      },
      {
        id: "ce-flt-three-dimes",
        label: "Three dimes: prices=[0.1, 0.1, 0.1], budget=0.3",
        args: [[0.1, 0.1, 0.1], 0.3],
        expected: true,
        minimalityScore: 0.96,
        targetsMisconceptionId: "m-float-exact-equality",
        cognitiveConflictPrompt:
          "Three `0.1` additions accumulate `0.30000000000000004`, failing strict equality against `0.3`.",
        visualKind: "float-precision",
      },
      {
        id: "ce-flt-11-22",
        label: "Cart total: prices=[1.1, 2.2], budget=3.3",
        args: [[1.1, 2.2], 3.3],
        expected: true,
        minimalityScore: 0.93,
        targetsMisconceptionId: "m-float-exact-equality",
        cognitiveConflictPrompt:
          "`1.1 + 2.2` evaluates to `3.3000000000000003`, breaking strict `=== 3.3`.",
        visualKind: "float-precision",
      },
    ],
  },

  {
    id: "closure-loop-capture",
    title: "Loop `var` Closure Capture Trap",
    subtitle: "Why deferred callbacks in a `var` loop all return the final iteration's value",
    domain: "programming-models",
    mode: "code",
    difficulty: "Deceptive",
    estimatedMinutes: 5,
    illusionHook:
      "Empty inputs, single-item arrays `[42]`, and uniform arrays `[7, 7, 7]` pass 100% of surface tests — hiding that every closure points to one shared function-scoped `var` binding.",
    learningObjective:
      "Distinguish closure capture-by-reference over a hoisted `var` slot from per-iteration `let` / `const` block bindings.",
    prompt:
      "Write `runDeferredCallbacks(values)` that creates an array of zero-argument callback functions (one per element in `values`) and then invokes all of them via `callbacks.map((fn) => fn())`, returning the original values in order.",
    functionName: "runDeferredCallbacks",
    referenceSolutionCode: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (let i = 0; i < values.length; i++) {
    const item = values[i];
    callbacks.push(() => item);
  }
  return callbacks.map((fn) => fn());
}`,
    codePresets: [
      {
        id: "closure-var-item-bug",
        label: "Hoisted `var item` Bug (Passes Single & Uniform Tests)",
        tag: "deceptive-bug",
        studentAssumption:
          "Declaring `var item = values[i]` inside the loop body creates a fresh variable snapshot for each callback.",
        code: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (var i = 0; i < values.length; i++) {
    var item = values[i];
    callbacks.push(() => item);
  }
  return callbacks.map((fn) => fn());
}`,
      },
      {
        id: "closure-var-index-bug",
        label: "Shared `var i` Index Capture Bug",
        tag: "alt-bug",
        studentAssumption:
          "Each arrow function freezes the current numeric value of `i` at the moment `callbacks.push` runs.",
        code: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (var i = 0; i < values.length; i++) {
    callbacks.push(() => values[i]);
  }
  return callbacks.map((fn) => fn());
}`,
      },
      {
        id: "closure-let-fix",
        label: "Block-Scoped `let` / `const` Fix",
        tag: "fixed",
        studentAssumption:
          "Each `for (let ...)` iteration allocates a fresh lexical environment binding captured independently by its closure.",
        code: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (let i = 0; i < values.length; i++) {
    const item = values[i];
    callbacks.push(() => item);
  }
  return callbacks.map((fn) => fn());
}`,
      },
    ],
    surfaceTests: [
      {
        id: "st-cls-1",
        label: "Empty list: [] -> []",
        args: [[]],
        expected: [],
        whyDeceptive: "Zero iterations never expose shared closure bindings.",
      },
      {
        id: "st-cls-2",
        label: "Single item: [42] -> [42]",
        args: [[42]],
        expected: [42],
        whyDeceptive: "With 1 element, the final `var item` slot equals the only element.",
      },
      {
        id: "st-cls-3",
        label: "Uniform items: [7, 7, 7] -> [7, 7, 7]",
        args: [[7, 7, 7]],
        expected: [7, 7, 7],
        whyDeceptive: "Overwriting the shared `var` slot with identical values hides aliasing across iterations.",
      },
    ],
    concepts: [
      {
        id: "c-var-hoisting",
        label: "Function-Scoped `var` Hoisting",
        description: "`var` declarations allocate a single binding per enclosing function, not per loop block.",
        prereqIds: [],
        position: { x: 20, y: 50 },
      },
      {
        id: "c-closure-binding",
        label: "Closure Binding Capture",
        description: "Closures capture live variable bindings (references to lexical slots), not static value snapshots.",
        prereqIds: ["c-var-hoisting"],
        position: { x: 255, y: 50 },
      },
      {
        id: "c-block-env",
        label: "Per-Iteration Block Scope (`let`/`const`)",
        description: "`let`/`const` inside loops creates a distinct lexical environment for each iteration.",
        prereqIds: ["c-closure-binding"],
        position: { x: 490, y: 50 },
      },
    ],
    misconceptions: [
      {
        id: "m-closure-captures-value-snapshot",
        code: "MEM-CLS-01",
        name: "Value-Snapshot Illusion in Loop Closures",
        shortLabel: "Shared `var` Closure Bug",
        description:
          "Believes creating a closure inside a `var` loop freezes the current value instead of referencing a single mutable function-scoped binding.",
        cognitiveRoot:
          "Confusing closure lexical-binding capture with pass-by-value snapshotting under `var` hoisting.",
        prior: 0.55,
        linkedConceptId: "c-closure-binding",
        astSignals: [
          {
            signalId: "var_in_for_loop_header",
            label: "Function-scoped `var` binding declared inside loop",
            likelihoodIfPresent: 0.89,
            likelihoodIfAbsent: 0.08,
          },
          {
            signalId: "closure_captures_loop_var",
            label: "Deferred closure captures shared `var` loop variable",
            likelihoodIfPresent: 0.96,
            likelihoodIfAbsent: 0.05,
          },
        ],
        socraticLadder: {
          level1Observe:
            "Your code passed `[42]` and `[7, 7, 7]`, yet on `[1, 2]` every callback returned `2` (or `undefined`). When does `() => item` actually read `item` — during `push`, or later during `map`?",
          level2Confront:
            "How many separate memory slots does `var item` create across 2 loop iterations in JavaScript? What value sits inside that slot after the loop finishes?",
          level3Scaffold:
            "Because `var` is function-scoped, every iteration overwrites the same single binding. Which declaration keyword gives each loop iteration its own independent block-scoped binding?",
        },
        teachBack: {
          prompt:
            "Apprentice Devon declared `var copy = values[i];` inside a `for (var i ...)` loop, believing copying into a local `var` freezes each callback's value. Catch the bug and break it with a minimal array.",
          apprenticeName: "Apprentice Devon",
          apprenticeClaim:
            "I copied `values[i]` into a fresh variable `var copy` inside the loop braces, so each arrow function now has its own separate copy!",
          apprenticeCode: `function runDeferredCallbacks(values) {
  const callbacks = [];
  for (var i = 0; i < values.length; i++) {
    var copy = values[i];
    callbacks.push(() => copy);
  }
  return callbacks.map((fn) => fn());
}`,
          functionName: "runDeferredCallbacks",
          apprenticeFaultyRunnerId: "closure-var-apprentice",
          correctOptions: [
            "`var` is function-scoped rather than block-scoped, so `var copy` still shares one single binding overwritten on every iteration before the callbacks run.",
          ],
          distractorOptions: [
            "Arrow functions cannot access variables declared outside their parentheses.",
            "`callbacks.map` executes callbacks in reverse order.",
          ],
          sampleCounterexampleInput: "[[1, 2]]",
          keyPrincipleKeywords: [
            "var",
            "let",
            "const",
            "block",
            "scope",
            "hoist",
            "binding",
            "shared",
            "reference",
            "closure",
          ],
          idealExplanation:
            "`var` is function-scoped, not block-scoped, so every iteration mutates the same shared binding; switching to `let` or `const` creates a fresh lexical binding per iteration.",
        },
      },
    ],
    counterexamplePool: [
      {
        id: "ce-cls-pair",
        label: "Minimal 2-element distinct list: values=[1, 2]",
        args: [[1, 2]],
        expected: [1, 2],
        minimalityScore: 0.99,
        targetsMisconceptionId: "m-closure-captures-value-snapshot",
        cognitiveConflictPrompt:
          "On `[1, 2]`, iteration 1 overwrote the single shared `var` slot before any callback executed — clobbering callback #0!",
        visualKind: "closure-scope",
      },
      {
        id: "ce-cls-triple",
        label: "Three distinct tasks: values=[10, 20, 30]",
        args: [[10, 20, 30]],
        expected: [10, 20, 30],
        minimalityScore: 0.94,
        targetsMisconceptionId: "m-closure-captures-value-snapshot",
        cognitiveConflictPrompt:
          "All three deferred closures read the same post-loop `var` binding instead of their respective iteration values.",
        visualKind: "closure-scope",
      },
    ],
  },
];

export function getScenarioById(id: string): ScenarioSpec | undefined {
  return SCENARIO_CATALOG.find((s) => s.id === id);
}
