import { NextResponse } from "next/server";
import { runDiagnosticPipeline } from "@/lib/engine/orchestrator";
import type { DiagnoseRequest } from "@/lib/engine/types";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as DiagnoseRequest;
    if (!body?.scenarioId) {
      return NextResponse.json(
        { error: "Missing required field: scenarioId" },
        { status: 400 }
      );
    }
    const result = await runDiagnosticPipeline(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal diagnostic error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
