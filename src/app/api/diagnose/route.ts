import { NextResponse } from "next/server";
import { readJsonBodyWithByteLimit } from "@/lib/engine/http-limits";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import type { DiagnoseRequest } from "@/lib/engine/types";

const MAX_REQUEST_BYTES = 32_768;
const MAX_CODE_CHARS = 16_000;
const MAX_FOLLOWUP_CHARS = 1_000;
const MAX_ASSUMPTION_CHARS = 1_000;

export async function POST(request: Request) {
  const parsed = await readJsonBodyWithByteLimit<DiagnoseRequest>(
    request,
    MAX_REQUEST_BYTES
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  if (!body || typeof body !== "object" || !body.scenarioId) {
    return NextResponse.json(
      { error: "Missing required field: scenarioId" },
      { status: 400 }
    );
  }
  if (typeof body.code === "string" && body.code.length > MAX_CODE_CHARS) {
    return NextResponse.json(
      { error: `Code exceeds maximum allowed length (${MAX_CODE_CHARS} characters).` },
      { status: 400 }
    );
  }
  if (
    typeof body.studentFollowUp === "string" &&
    body.studentFollowUp.length > MAX_FOLLOWUP_CHARS
  ) {
    return NextResponse.json(
      { error: `Follow-up message exceeds ${MAX_FOLLOWUP_CHARS} characters.` },
      { status: 400 }
    );
  }
  if (
    typeof body.studentAssumption === "string" &&
    body.studentAssumption.length > MAX_ASSUMPTION_CHARS
  ) {
    return NextResponse.json(
      { error: `Assumption exceeds ${MAX_ASSUMPTION_CHARS} characters.` },
      { status: 400 }
    );
  }

  try {
    const result = await runDiagnosticPipeline(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal diagnostic error";
    const status = message.startsWith("Unknown scenario:") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
