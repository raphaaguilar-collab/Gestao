import { NextResponse } from "next/server";

import { checkHealth } from "@/lib/api-store";

export async function GET() {
  try {
    const health = await checkHealth();
    return NextResponse.json(health);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Falha na conexao com Supabase." },
      { status: 500 },
    );
  }
}