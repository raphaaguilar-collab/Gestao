import { NextResponse } from "next/server";

import { deleteUserFromDb } from "@/lib/api-store";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    await deleteUserFromDb(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Erro ao excluir usuário." },
      { status: 500 },
    );
  }
}
