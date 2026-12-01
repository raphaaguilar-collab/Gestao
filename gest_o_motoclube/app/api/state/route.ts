import { NextResponse } from "next/server";

import { readCompositeState, writeCompositeState } from "@/lib/api-store";

export async function GET() {
  try {
    const state = await readCompositeState();
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel ler o estado do sistema." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const state = body?.state;

    if (!state || typeof state !== "object") {
      return NextResponse.json(
        { error: "Payload invalido. Envie { state: {...} }." },
        { status: 400 },
      );
    }

    await writeCompositeState(state);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel salvar o estado no Supabase." },
      { status: 500 },
    );
  }
}