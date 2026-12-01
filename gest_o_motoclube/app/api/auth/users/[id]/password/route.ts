import { NextRequest, NextResponse } from "next/server";

import { changeUserPasswordInDb, isStrongPassword } from "@/lib/api-store";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { password } = body || {};

    if (!isStrongPassword(password)) {
      return NextResponse.json(
        { error: "A senha deve ter pelo menos 8 caracteres, incluindo uma letra, um número e um caractere especial." },
        { status: 400 },
      );
    }

    await changeUserPasswordInDb(id, password);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Erro ao redefinir senha." },
      { status: 500 },
    );
  }
}
