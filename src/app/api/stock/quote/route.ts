import { fetchStockQuote, normalizeJapaneseSymbol } from "@/lib/stock/yahoo";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol")?.trim() ?? "";

  if (!symbol) {
    return NextResponse.json(
      { error: "証券コードまたはシンボルを指定してください" },
      { status: 400 },
    );
  }

  const normalized = normalizeJapaneseSymbol(symbol) ?? symbol.toUpperCase();
  if (!/^\d{4}\.T$/.test(normalized) && !normalized.includes(".")) {
    return NextResponse.json(
      { error: "日本株は4桁の証券コード（例: 7203）で指定してください" },
      { status: 400 },
    );
  }

  try {
    const quote = await fetchStockQuote(normalized);
    return NextResponse.json(quote);
  } catch (error) {
    console.error("[stock/quote]", error);
    return NextResponse.json(
      { error: "株価・配当の取得に失敗しました" },
      { status: 502 },
    );
  }
}
