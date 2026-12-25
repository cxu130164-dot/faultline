import * as acorn from "acorn";
import type { AstAnalysisReport, AstDetectedSignal } from "./types";

interface GenericNode {
  type: string;
  start?: number;
  end?: number;
  loc?: { start: { line: number; column: number } };
  [key: string]: unknown;
}

/**
 * 递归遍历 Acorn 生成的标准 ESTree AST 节点
 */
function walkAst(node: unknown, visitor: (n: GenericNode) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  const typed = node as GenericNode;
  if (typeof typed.type === "string") {
    visitor(typed);
  }
  for (const key of Object.keys(typed)) {
    if (key === "loc" || key === "start" || key === "end") continue;
    walkAst(typed[key], visitor);
  }
}

function getLineSnippet(code: string, line: number): string {
  const lines = code.split(/\r?\n/);
  const target = lines[Math.max(0, line - 1)] ?? "";
  return target.trim().slice(0, 120);
}

/**
 * 基于 Acorn 的确定性 JavaScript AST 误区特征提取器
 * 直接从语法树提取循环不变量、贪心排序、未取整中点、浅拷贝引用共享与递归边界信号，
 * 彻底替代粗糙正则猜测，为贝叶斯认知误区图提供可溯源行号证据。
 */
export function analyzeCodeAst(
  code: string,
  expectedFunctionName?: string
): AstAnalysisReport {
  let ast: GenericNode;
  try {
    ast = acorn.parse(code, {
      ecmaVersion: 2022,
      sourceType: "script",
      locations: true,
    }) as unknown as GenericNode;
  } catch (err) {
    return {
      parseOk: false,
      parseError: err instanceof Error ? err.message : "Syntax error while parsing AST",
      cyclomaticComplexity: 1,
      loopCount: 0,
      recursionDetected: false,
      signals: [],
    };
  }

  let functionNameFound: string | undefined;
  let cyclomaticComplexity = 1;
  let loopCount = 0;
  let recursionDetected = false;
  let hasSortDescending = false;
  let sortLine = 1;
  let hasGreedySubtractOrDiv = false;
  let greedyLine = 1;
  let hasDpTable = false;
  let hasClosedRightInit = false;
  let hasStrictLtWhile = false;
  let strictLtLine = 1;
  let hasUnflooredMid = false;
  let unflooredMidLine = 1;
  let hasFillWithContainer = false;
  let fillContainerLine = 1;
  let hasParityCheck = false;
  let hasNegativeGuard = false;
  let hasHalvingCall = false;
  let halvingLine = 1;
  let hasFloatAccumulation = false;
  let hasDirectFloatEquality = false;
  let floatEqualityLine = 1;
  let hasFloatToleranceOrScaling = false;
  let hasVarInForLoop = false;
  let varForLine = 1;
  let hasClosureCapturingVar = false;
  let closureCaptureLine = 1;

  const detectedNames = new Set<string>();

  walkAst(ast, (node) => {
    if (node.type === "FunctionDeclaration") {
      const id = node.id as { name?: string } | null;
      if (id?.name) {
        detectedNames.add(id.name);
        if (!functionNameFound || id.name === expectedFunctionName) {
          functionNameFound = id.name;
        }
      }
    }

    if (node.type === "VariableDeclarator") {
      const id = node.id as { name?: string } | null;
      const init = node.init as GenericNode | null;
      if (
        id?.name &&
        init &&
        (init.type === "ArrowFunctionExpression" ||
          init.type === "FunctionExpression")
      ) {
        detectedNames.add(id.name);
        if (!functionNameFound || id.name === expectedFunctionName) {
          functionNameFound = id.name;
        }
      }
      // 检测 `right = nums.length - 1` 闭区间初始化
      if (init && init.type === "BinaryExpression" && init.operator === "-") {
        const leftTxt = code.slice(init.start ?? 0, init.end ?? 0);
        if (/\.length\s*-\s*1/.test(leftTxt)) {
          hasClosedRightInit = true;
        }
      }
      // 检测 DP/memo 数组初始化（如 new Array(amount + 1) / Array(amount + 1) / memo）
      if (id?.name && /dp|memo|table|cache/i.test(id.name)) {
        hasDpTable = true;
      }
      if (init && typeof init.start === "number" && typeof init.end === "number") {
        const snippet = code.slice(init.start, init.end);
        if (/Array\s*\(\s*[a-zA-Z_$][\w$]*\s*\+\s*1\s*\)/.test(snippet)) {
          hasDpTable = true;
        }
        // 检测未取整中点 `mid = (left + right) / 2`
        if (
          id?.name &&
          /mid/i.test(id.name) &&
          init.type === "BinaryExpression" &&
          init.operator === "/" &&
          !/Math\.floor|Math\.trunc|>>/.test(snippet)
        ) {
          hasUnflooredMid = true;
          unflooredMidLine = node.loc?.start.line ?? 1;
        }
      }
    }

    // 圈复杂度计数
    if (
      node.type === "IfStatement" ||
      node.type === "ConditionalExpression" ||
      node.type === "SwitchCase" ||
      node.type === "LogicalExpression"
    ) {
      cyclomaticComplexity += 1;
    }

    if (
      node.type === "ForStatement" ||
      node.type === "ForOfStatement" ||
      node.type === "ForInStatement" ||
      node.type === "WhileStatement" ||
      node.type === "DoWhileStatement"
    ) {
      loopCount += 1;
      cyclomaticComplexity += 1;
    }

    // 检测 while (left < right) 严格小于
    if (node.type === "WhileStatement") {
      const test = node.test as GenericNode | null;
      if (test && test.type === "BinaryExpression" && test.operator === "<") {
        const txt = code.slice(test.start ?? 0, test.end ?? 0);
        if (/left|low|lo|start|l\b/i.test(txt) && /right|high|hi|end|r\b/i.test(txt)) {
          hasStrictLtWhile = true;
          strictLtLine = node.loc?.start.line ?? 1;
        }
      }
    }

    // 检测 for 循环中的 var 声明以及被循环内闭包捕获的共享函数级绑定
    if (node.type === "ForStatement") {
      const forVarNames = new Set<string>();
      const initNode = node.init as GenericNode | null;
      if (initNode && initNode.type === "VariableDeclaration" && initNode.kind === "var") {
        const decls = (initNode.declarations as GenericNode[] | undefined) ?? [];
        for (const d of decls) {
          const id = d.id as { name?: string } | null;
          if (id?.name) forVarNames.add(id.name);
        }
        if (forVarNames.size > 0) {
          hasVarInForLoop = true;
          varForLine = initNode.loc?.start.line ?? node.loc?.start.line ?? 1;
        }
      }
      // 同时收集循环体内的 var 声明（var 存在函数级提升，循环每轮共享同一个槽）
      walkAst(node.body, (inner) => {
        if (inner.type === "VariableDeclaration" && inner.kind === "var") {
          const decls = (inner.declarations as GenericNode[] | undefined) ?? [];
          for (const d of decls) {
            const id = d.id as { name?: string } | null;
            if (id?.name) {
              forVarNames.add(id.name);
              if (!hasVarInForLoop) {
                hasVarInForLoop = true;
                varForLine = inner.loc?.start.line ?? node.loc?.start.line ?? 1;
              }
            }
          }
        }
      });

      if (forVarNames.size > 0) {
        walkAst(node.body, (inner) => {
          if (
            inner.type === "ArrowFunctionExpression" ||
            inner.type === "FunctionExpression" ||
            inner.type === "FunctionDeclaration"
          ) {
            const paramNames = new Set<string>();
            const params = (inner.params as GenericNode[] | undefined) ?? [];
            for (const p of params) {
              if (p.type === "Identifier" && typeof p.name === "string") {
                paramNames.add(p.name);
              }
            }
            let captured = false;
            walkAst(inner.body, (fnNode) => {
              if (
                fnNode.type === "Identifier" &&
                typeof fnNode.name === "string" &&
                forVarNames.has(fnNode.name) &&
                !paramNames.has(fnNode.name)
              ) {
                captured = true;
              }
            });
            if (captured) {
              hasClosureCapturingVar = true;
              closureCaptureLine = inner.loc?.start.line ?? varForLine;
            }
          }
        });
      }
    }

    // 检测递归调用 & 二分减半递归
    if (node.type === "CallExpression") {
      const callee = node.callee as GenericNode | null;
      const targetName = expectedFunctionName ?? functionNameFound;
      if (
        callee &&
        callee.type === "Identifier" &&
        typeof callee.name === "string" &&
        (callee.name === targetName || detectedNames.has(callee.name))
      ) {
        recursionDetected = true;
        const callText = code.slice(node.start ?? 0, node.end ?? 0);
        if (/\/\s*2|>>\s*1/.test(callText)) {
          hasHalvingCall = true;
          halvingLine = node.loc?.start.line ?? 1;
        }
      }

      // 检测 `.sort((a, b) => b - a)` 降序排序
      if (callee && callee.type === "MemberExpression") {
        const prop = callee.property as { name?: string } | null;
        if (prop?.name === "sort") {
          const callTxt = code.slice(node.start ?? 0, node.end ?? 0);
          if (/b\s*-\s*a/.test(callTxt)) {
            hasSortDescending = true;
            sortLine = node.loc?.start.line ?? 1;
          }
        }
        // 检测 `.reduce(...)` 累加以及 `Math.abs` / `Math.round` / `.toFixed` 浮点容差与整数缩放
        if (prop?.name === "reduce") {
          hasFloatAccumulation = true;
        }
        if (prop?.name === "abs" || prop?.name === "round" || prop?.name === "toFixed") {
          hasFloatToleranceOrScaling = true;
        }
        // 检测 `.fill(Array(...))` / `.fill([...])` / `.fill(row)` 浅拷贝引用陷阱
        if (prop?.name === "fill") {
          const args = (node.arguments as GenericNode[] | undefined) ?? [];
          if (args.length >= 1) {
            const arg0 = args[0];
            const argTxt = code.slice(arg0.start ?? 0, arg0.end ?? 0);
            const isPrimitiveLiteral =
              arg0.type === "Literal" &&
              (typeof arg0.value === "number" ||
                typeof arg0.value === "string" ||
                typeof arg0.value === "boolean" ||
                arg0.value === null);
            const isInfinityIdent =
              arg0.type === "Identifier" && arg0.name === "Infinity";
            if (
              !isPrimitiveLiteral &&
              !isInfinityIdent &&
              (arg0.type === "CallExpression" ||
                arg0.type === "NewExpression" ||
                arg0.type === "ArrayExpression" ||
                arg0.type === "ObjectExpression" ||
                (arg0.type === "Identifier" && /row|arr|list|obj|cell/i.test(argTxt)))
            ) {
              hasFillWithContainer = true;
              fillContainerLine = node.loc?.start.line ?? 1;
            }
          }
        }
      }
    }

    // 检测浮点累加赋值 `total += p` / `sum += x`
    if (node.type === "AssignmentExpression" && node.operator === "+=") {
      const leftTxt = code.slice(
        ((node.left as GenericNode | null)?.start as number | undefined) ?? 0,
        ((node.left as GenericNode | null)?.end as number | undefined) ?? 0
      );
      if (/total|sum|acc|price|cost|spent|val|amount/i.test(leftTxt)) {
        hasFloatAccumulation = true;
      }
    }

    // 检测 Number.EPSILON 容差常量
    if (node.type === "Identifier" && node.name === "EPSILON") {
      hasFloatToleranceOrScaling = true;
    }

    // 检测直接等值比较 `total === budget`（排除与 0/null/undefined 字面量比较）
    if (
      node.type === "BinaryExpression" &&
      (node.operator === "===" || node.operator === "==")
    ) {
      const left = node.left as GenericNode | null;
      const right = node.right as GenericNode | null;
      const isZeroOrNullish = (n: GenericNode | null) =>
        Boolean(
          n &&
            ((n.type === "Literal" && (n.value === 0 || n.value === null)) ||
              (n.type === "Identifier" && (n.name === "undefined" || n.name === "Infinity")))
        );
      if (!isZeroOrNullish(left) && !isZeroOrNullish(right)) {
        const exprTxt = code.slice(node.start ?? 0, node.end ?? 0);
        if (/total|sum|acc|price|cost|spent|budget|reduce|\+/i.test(exprTxt)) {
          hasDirectFloatEquality = true;
          floatEqualityLine = node.loc?.start.line ?? 1;
        }
      }
    }

    // 检测贪心扣除循环特征（remaining -= coin / remaining %= coin / Math.floor(remaining / coin)）
    if (
      node.type === "AssignmentExpression" &&
      (node.operator === "-=" || node.operator === "%=")
    ) {
      const txt = code.slice(node.start ?? 0, node.end ?? 0);
      if (/remain|left|amount|target/i.test(txt) && /coin|c\b|denom/i.test(txt)) {
        hasGreedySubtractOrDiv = true;
        greedyLine = node.loc?.start.line ?? 1;
      }
    }

    // 检测奇偶判断 `n % 2` / `n & 1`
    if (
      node.type === "BinaryExpression" &&
      ((node.operator === "%" && code.slice(node.start ?? 0, node.end ?? 0).includes("2")) ||
        (node.operator === "&" && code.slice(node.start ?? 0, node.end ?? 0).includes("1")))
    ) {
      hasParityCheck = true;
    }

    // 检测负数守卫 `n < 0`
    if (node.type === "BinaryExpression" && node.operator === "<") {
      const txt = code.slice(node.start ?? 0, node.end ?? 0);
      if (/^[a-zA-Z_$][\w$]*\s*<\s*0$/.test(txt.trim())) {
        hasNegativeGuard = true;
      }
    }
  });

  const signals: AstDetectedSignal[] = [];

  if (hasSortDescending) {
    signals.push({
      signalId: "sort_descending",
      label: "Descending coin sort detected (`b - a`)",
      line: sortLine,
      snippet: getLineSnippet(code, sortLine),
      confidence: 0.95,
    });
  }

  if (hasGreedySubtractOrDiv) {
    signals.push({
      signalId: "greedy_subtraction_loop",
      label: "Single-pass irreversible remainder reduction (`-=` / `%=`)",
      line: greedyLine,
      snippet: getLineSnippet(code, greedyLine),
      confidence: 0.94,
    });
  }

  if (!hasDpTable && (hasSortDescending || hasGreedySubtractOrDiv)) {
    signals.push({
      signalId: "no_dp_table",
      label: "No subproblem state array or memoization structure detected",
      line: 1,
      snippet: getLineSnippet(code, 1),
      confidence: 0.9,
    });
  }

  if (hasClosedRightInit && hasStrictLtWhile) {
    signals.push({
      signalId: "bs_strict_lt_with_closed_right",
      label: "Closed interval `length - 1` combined with strict `while (left < right)`",
      line: strictLtLine,
      snippet: getLineSnippet(code, strictLtLine),
      confidence: 0.97,
    });
  }

  if (hasUnflooredMid) {
    signals.push({
      signalId: "unfloored_midpoint_division",
      label: "Floating-point midpoint division without integer truncation",
      line: unflooredMidLine,
      snippet: getLineSnippet(code, unflooredMidLine),
      confidence: 0.98,
    });
  }

  if (hasFillWithContainer) {
    signals.push({
      signalId: "array_fill_object_literal_or_array",
      label: "`.fill(...)` passes a single shared reference container into every slot",
      line: fillContainerLine,
      snippet: getLineSnippet(code, fillContainerLine),
      confidence: 0.98,
    });
  }

  if (recursionDetected && hasHalvingCall && !hasParityCheck) {
    signals.push({
      signalId: "recursion_missing_parity_check",
      label: "Recursive exponent halving lacks odd/even parity check (`n % 2`)",
      line: halvingLine,
      snippet: getLineSnippet(code, halvingLine),
      confidence: 0.95,
    });
  }

  if (recursionDetected && hasHalvingCall && !hasNegativeGuard) {
    signals.push({
      signalId: "recursion_missing_negative_guard",
      label: "Recursive halving lacks negative-input guard (`n < 0`)",
      line: halvingLine,
      snippet: getLineSnippet(code, halvingLine),
      confidence: 0.91,
    });
  }

  if (hasFloatAccumulation && hasDirectFloatEquality && !hasFloatToleranceOrScaling) {
    signals.push({
      signalId: "float_direct_strict_equality",
      label: "Direct `===` comparison on accumulated IEEE-754 floating-point total",
      line: floatEqualityLine,
      snippet: getLineSnippet(code, floatEqualityLine),
      confidence: 0.97,
    });
    signals.push({
      signalId: "no_epsilon_or_integer_scaling",
      label: "No epsilon tolerance (`Math.abs(a - b) < eps`) or integer-cent scaling detected",
      line: floatEqualityLine,
      snippet: getLineSnippet(code, floatEqualityLine),
      confidence: 0.93,
    });
  }

  if (hasVarInForLoop) {
    signals.push({
      signalId: "var_in_for_loop_header",
      label: "Function-scoped `var` binding declared inside loop",
      line: varForLine,
      snippet: getLineSnippet(code, varForLine),
      confidence: 0.94,
    });
  }

  if (hasClosureCapturingVar) {
    signals.push({
      signalId: "closure_captures_loop_var",
      label: "Deferred closure captures shared function-scoped `var` binding across iterations",
      line: closureCaptureLine,
      snippet: getLineSnippet(code, closureCaptureLine),
      confidence: 0.98,
    });
  }

  return {
    parseOk: true,
    functionNameFound,
    cyclomaticComplexity,
    loopCount,
    recursionDetected,
    signals,
  };
}
