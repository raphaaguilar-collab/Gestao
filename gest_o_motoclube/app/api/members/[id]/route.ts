import { NextResponse } from "next/server";

import { removeMember, upsertMember } from "@/lib/api-store";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const member = await request.json();

    if (!member || typeof member !== "object" || !id) {
      return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
    }

    if (member.id && member.id !== id) {
      return NextResponse.json(
        { error: "ID no corpo nao corresponde ao parametro." },
        { status: 400 },
      );
    }

    const patente = typeof member.patente === "string" ? member.patente.trim() : "";
    if (!patente) {
      return NextResponse.json(
        { error: "Patente e obrigatoria." },
        { status: 400 },
      );
    }

    const result = await upsertMember(id, member);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("Erro ao salvar membro:", error);
    return NextResponse.json(
      {
        error: "Nao foi possivel salvar o membro.",
        details: process.env.NODE_ENV === "development" ? error?.message || String(error) : undefined,
      },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json({ error: "ID invalido." }, { status: 400 });
    }

    const result = await removeMember(id);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("Erro ao excluir membro:", error);
    return NextResponse.json(
      {
        error: "Nao foi possivel excluir o membro.",
        details: process.env.NODE_ENV === "development" ? error?.message || String(error) : undefined,
      },
      { status: 500 },
    );
  }
}