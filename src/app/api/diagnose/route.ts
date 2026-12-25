import { NextResponse } from "next/server";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import type { DiagnoseRequest } from "@/lib/engine/types";

const MAX_REQUEST_BYTES = 32_768;
const MAX_CODE_CHARS = 16_000;
const MAX_FOLLOWUP_CHARS = 1_000;

export async function POST(request: Request) {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json(
      { error: "Unable to read request body." },
      { status: 400 }
    );
  }
  if (rawText.length > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: `Request payload exceeds ${MAX_REQUEST_BYTES} bytes.` },
      { status: 413 }
    );
  }

  let body: DiagnoseRequest;
  try {
    body = JSON.parse(rawText) as DiagnoseRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
  if (!body?.scenarioId || typeof body.scenarioId !== "string") {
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

  try {
    const result = await runDiagnosticPipeline(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal diagnostic error";
    const status = message.startsWith("Unknown scenario:") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
