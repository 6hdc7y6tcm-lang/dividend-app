import { searchStocks } from "@/lib/stock/yahoo";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (!query) {
    return NextResponse.json(
      { error: "検索キーワードを入力してください" },
      { status: 400 },
    );
  }

  try {
    const results = await searchStocks(query);
    return NextResponse.json({ results });
  } catch (error) {
    console.error("[stock/search]", error);
    return NextResponse.json(
      { error: "銘柄の検索に失敗しました" },
      { status: 502 },
    );
  }
}
