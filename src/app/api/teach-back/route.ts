import { NextResponse } from "next/server";
import { runTeachBackVerification } from "@/lib/engine/orchestrator";
import type { TeachBackRequest } from "@/lib/engine/types";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TeachBackRequest;
    if (!body?.scenarioId || !body?.misconceptionId) {
      return NextResponse.json(
        { error: "Missing required fields: scenarioId, misconceptionId" },
        { status: 400 }
      );
    }
    const result = await runTeachBackVerification(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Teach-back evaluation error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
