import { NextRequest, NextResponse } from "next/server";
import { resetMemberPassword } from "@/lib/api-store";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { error: "ID do membro é obrigatório." },
        { status: 400 },
      );
    }

    const result = await resetMemberPassword(id);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("Erro ao redefinir senha:", error);
    return NextResponse.json(
      { error: error.message || "Não foi possível redefinir a senha." },
      { status: 500 },
    );
  }
}
