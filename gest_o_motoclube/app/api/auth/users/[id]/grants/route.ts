import { NextRequest, NextResponse } from "next/server";

import { updateUserGrantsInDb } from "@/lib/api-store";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { grants } = body || {};

    if (!Array.isArray(grants)) {
      return NextResponse.json(
        { error: "grants deve ser um array." },
        { status: 400 },
      );
    }

    await updateUserGrantsInDb(id, grants);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Erro ao atualizar permissões." },
      { status: 500 },
    );
  }
}
