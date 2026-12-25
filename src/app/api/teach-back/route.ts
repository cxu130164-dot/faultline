import { NextResponse } from "next/server";
import { runTeachBackVerification } from "@/lib/engine/orchestrator";
import type { TeachBackRequest } from "@/lib/engine/types";

export async function POST(request: Request) {
  let body: TeachBackRequest;
  try {
    body = (await request.json()) as TeachBackRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
  if (!body?.scenarioId || !body?.misconceptionId) {
    return NextResponse.json(
      { error: "Missing required fields: scenarioId, misconceptionId" },
      { status: 400 }
    );
  }
  try {
    const result = await runTeachBackVerification(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Teach-back evaluation error";
    const status = message.startsWith("Unknown scenario:") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
