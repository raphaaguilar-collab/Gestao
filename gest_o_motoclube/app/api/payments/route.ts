import { NextResponse } from "next/server";

import { listPayments } from "@/lib/api-store";

export async function GET() {
  try {
    const payments = await listPayments();
    return NextResponse.json({ payments });
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel ler os pagamentos." },
      { status: 500 },
    );
  }
}