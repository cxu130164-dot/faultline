import { NextResponse } from "next/server";
import { CUSTOM_LAB_LIMITS, runCustomDiagnostic } from "@/lib/engine/orchestrator";
import { VALID_FUNCTION_NAME_RE } from "@/lib/engine/sandbox";
import type { CustomDiagnoseRequest } from "@/lib/engine/types";

const MAX_REQUEST_BYTES = 40_960;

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

  let body: CustomDiagnoseRequest;
  try {
    body = JSON.parse(rawText) as CustomDiagnoseRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
  if (
    typeof body?.functionName !== "string" ||
    typeof body?.studentCode !== "string" ||
    typeof body?.referenceCode !== "string" ||
    !body.functionName.trim() ||
    !body.studentCode.trim() ||
    !body.referenceCode.trim()
  ) {
    return NextResponse.json(
      { error: "Missing required fields: functionName, studentCode, referenceCode" },
      { status: 400 }
    );
  }
  if (!VALID_FUNCTION_NAME_RE.test(body.functionName.trim())) {
    return NextResponse.json(
      { error: "Invalid functionName identifier." },
      { status: 400 }
    );
  }
  if (
    body.studentCode.length > CUSTOM_LAB_LIMITS.maxCodeChars ||
    body.referenceCode.length > CUSTOM_LAB_LIMITS.maxCodeChars
  ) {
    return NextResponse.json(
      {
        error: `Student and reference code must each be <= ${CUSTOM_LAB_LIMITS.maxCodeChars} characters.`,
      },
      { status: 400 }
    );
  }
  if (
    typeof body.candidateInputsJson !== "string" ||
    body.candidateInputsJson.length > CUSTOM_LAB_LIMITS.maxCandidateJsonChars
  ) {
    return NextResponse.json(
      {
        error: `candidateInputsJson must be a string <= ${CUSTOM_LAB_LIMITS.maxCandidateJsonChars} characters.`,
      },
      { status: 400 }
    );
  }

  try {
    const result = await runCustomDiagnostic(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Custom sandbox error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
