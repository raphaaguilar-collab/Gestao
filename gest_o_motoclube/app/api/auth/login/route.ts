import { NextRequest, NextResponse } from "next/server";

import { loginUser } from "@/lib/api-store";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { username, password } = body || {};

    if (!username || !password) {
      return NextResponse.json(
        { error: "Usuário e senha são obrigatórios." },
        { status: 400 },
      );
    }

    const user = await loginUser(username, password);

    if (!user) {
      return NextResponse.json(
        { error: "Usuário ou senha inválidos." },
        { status: 401 },
      );
    }

    return NextResponse.json({ user });
  } catch (err: any) {
    if (err?.statusCode === 403) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Erro ao autenticar." },
      { status: 500 },
    );
  }
}
