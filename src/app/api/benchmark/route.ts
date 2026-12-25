import { NextResponse } from "next/server";
import { runFullBenchmark } from "@/eval/benchmark-engine";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "1";
    const summary = await runFullBenchmark(refresh);
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Benchmark error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
