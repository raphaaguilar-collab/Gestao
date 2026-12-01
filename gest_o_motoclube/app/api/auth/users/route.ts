import { NextRequest, NextResponse } from "next/server";

import { createOrUpdateUser, listUsersFromDb } from "@/lib/api-store";

export async function GET() {
  try {
    const users = await listUsersFromDb();
    return NextResponse.json({ users });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível listar os usuários." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, username, password, role } = body || {};

    if (!id || !username || !password) {
      return NextResponse.json(
        { error: "Campos obrigatórios: id, username, password." },
        { status: 400 },
      );
    }

    await createOrUpdateUser(id, username, password, role || "admin");
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const message = err?.message || "Erro ao salvar usuário.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
