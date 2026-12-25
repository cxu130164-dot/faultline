import { NextResponse } from "next/server";
import {
  exceedsJsonNestingDepth,
  readJsonBodyWithByteLimit,
} from "@/lib/engine/http-limits";
import { runTeachBackVerification } from "@/lib/engine/orchestrator";
import type { TeachBackRequest } from "@/lib/engine/types";

const MAX_REQUEST_BYTES = 16_384;
const MAX_OPTION_CHARS = 512;
const MAX_COUNTEREXAMPLE_CHARS = 2_048;
const MAX_EXPLANATION_CHARS = 2_000;
const MAX_COUNTEREXAMPLE_JSON_DEPTH = 6;

export async function POST(request: Request) {
  const parsed = await readJsonBodyWithByteLimit<TeachBackRequest>(
    request,
    MAX_REQUEST_BYTES
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  if (
    !body ||
    typeof body !== "object" ||
    typeof body.scenarioId !== "string" ||
    typeof body.misconceptionId !== "string" ||
    !body.scenarioId.trim() ||
    !body.misconceptionId.trim()
  ) {
    return NextResponse.json(
      { error: "Missing required fields: scenarioId, misconceptionId" },
      { status: 400 }
    );
  }
  if (
    typeof body.selectedBugOption !== "string" ||
    body.selectedBugOption.length > MAX_OPTION_CHARS
  ) {
    return NextResponse.json(
      { error: `selectedBugOption must be a string <= ${MAX_OPTION_CHARS} characters.` },
      { status: 400 }
    );
  }
  if (
    typeof body.counterexampleInput !== "string" ||
    body.counterexampleInput.length > MAX_COUNTEREXAMPLE_CHARS
  ) {
    return NextResponse.json(
      {
        error: `counterexampleInput must be a string <= ${MAX_COUNTEREXAMPLE_CHARS} characters.`,
      },
      { status: 400 }
    );
  }
  if (
    typeof body.explanation !== "string" ||
    body.explanation.length > MAX_EXPLANATION_CHARS
  ) {
    return NextResponse.json(
      { error: `explanation must be a string <= ${MAX_EXPLANATION_CHARS} characters.` },
      { status: 400 }
    );
  }

  // 若 counterexampleInput 为 JSON，先校验嵌套深度防止递归炸弹
  const trimmedCe = body.counterexampleInput.trim();
  if (trimmedCe.startsWith("[") || trimmedCe.startsWith("{")) {
    try {
      const ceJson = JSON.parse(trimmedCe);
      if (exceedsJsonNestingDepth(ceJson, MAX_COUNTEREXAMPLE_JSON_DEPTH)) {
        return NextResponse.json(
          {
            error: `counterexampleInput JSON nesting exceeds maximum depth (${MAX_COUNTEREXAMPLE_JSON_DEPTH}).`,
          },
          { status: 400 }
        );
      }
    } catch {
      // 非 JSON 字符串交由引擎返回友好格式提示
    }
  }

  try {
    const result = await runTeachBackVerification(body);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Teach-back evaluation error";
    const status = message.startsWith("Unknown scenario:") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
