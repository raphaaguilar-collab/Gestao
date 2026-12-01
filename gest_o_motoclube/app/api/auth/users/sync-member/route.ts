import { NextRequest, NextResponse } from "next/server";

import { isStrongPassword, removeMemberUserFromDb, syncMemberUserInDb } from "@/lib/api-store";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { member, action } = body || {};

    if (action === "remove" && member?.id) {
      await removeMemberUserFromDb(member.id);
      return NextResponse.json({ ok: true });
    }

    if (action === "change-password" && !isStrongPassword(member?.senha)) {
      return NextResponse.json(
        { error: "A senha deve ter pelo menos 8 caracteres, incluindo uma letra, um número e um caractere especial." },
        { status: 400 },
      );
    }

    if (!member?.id || !member?.codinome) {
      return NextResponse.json(
        { error: "Dados do membro inválidos." },
        { status: 400 },
      );
    }

    await syncMemberUserInDb(member);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Erro ao sincronizar usuário do membro." },
      { status: 500 },
    );
  }
}
