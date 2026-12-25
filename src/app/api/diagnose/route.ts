import { NextResponse } from "next/server";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import type { DiagnoseRequest } from "@/lib/engine/types";

export async function POST(request: Request) {
  let body: DiagnoseRequest;
  try {
    body = (await request.json()) as DiagnoseRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
  if (!body?.scenarioId) {
    return NextResponse.json(
      { error: "Missing required field: scenarioId" },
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
