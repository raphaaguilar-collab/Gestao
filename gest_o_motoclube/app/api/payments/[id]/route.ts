import { NextResponse } from "next/server";

import { removePayment, upsertPayment } from "@/lib/api-store";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const payment = await request.json();

    if (!payment || typeof payment !== "object" || !id) {
      return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
    }

    if (payment.id && payment.id !== id) {
      return NextResponse.json(
        { error: "ID no corpo nao corresponde ao parametro." },
        { status: 400 },
      );
    }

    const result = await upsertPayment(id, payment);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel salvar o pagamento." },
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

    const result = await removePayment(id);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel excluir o pagamento." },
      { status: 500 },
    );
  }
}