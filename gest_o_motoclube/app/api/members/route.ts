import { NextRequest, NextResponse } from "next/server";

import { listMembers } from "@/lib/api-store";

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") || "").trim();
    const members = await listMembers(q);
    return NextResponse.json({ members });
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel ler os membros." },
      { status: 500 },
    );
  }
}