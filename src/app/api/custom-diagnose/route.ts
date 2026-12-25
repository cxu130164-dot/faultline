import { NextResponse } from "next/server";
import { runCustomDiagnostic } from "@/lib/engine/orchestrator";
import type { CustomDiagnoseRequest } from "@/lib/engine/types";

export async function POST(request: Request) {
  let body: CustomDiagnoseRequest;
  try {
    body = (await request.json()) as CustomDiagnoseRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
  if (!body?.functionName || !body?.studentCode || !body?.referenceCode) {
    return NextResponse.json(
      { error: "Missing required fields: functionName, studentCode, referenceCode" },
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
