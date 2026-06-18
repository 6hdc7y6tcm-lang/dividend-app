import YahooFinance from "yahoo-finance2";
import type { StockQuote, StockSearchResult } from "./types";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const JPX_EXCHANGE = "JPX";

export function normalizeJapaneseSymbol(input: string): string | null {
  const trimmed = input.trim().toUpperCase();
  if (/^\d{4}$/.test(trimmed)) return `${trimmed}.T`;
  if (/^\d{4}\.T$/.test(trimmed)) return trimmed;
  return null;
}

type SearchQuoteLike = {
  symbol?: string;
  shortname?: string;
  exchange?: string;
};

function isSearchQuoteLike(value: unknown): value is SearchQuoteLike {
  return typeof value === "object" && value !== null;
}

function pickJapaneseQuote(quotes: unknown[]): StockSearchResult | null {
  const items = quotes.filter(isSearchQuoteLike);
  const jpx = items.find(
    (q) => q.symbol && q.exchange === JPX_EXCHANGE && q.shortname,
  );
  if (jpx?.symbol && jpx.shortname) {
    return {
      symbol: jpx.symbol,
      name: jpx.shortname,
      exchange: jpx.exchange ?? JPX_EXCHANGE,
    };
  }

  const tokyoSymbol = items.find(
    (q) => q.symbol?.endsWith(".T") && q.shortname,
  );
  if (tokyoSymbol?.symbol && tokyoSymbol.shortname) {
    return {
      symbol: tokyoSymbol.symbol,
      name: tokyoSymbol.shortname,
      exchange: tokyoSymbol.exchange ?? JPX_EXCHANGE,
    };
  }

  return null;
}

export async function searchStocks(query: string): Promise<StockSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const directSymbol = normalizeJapaneseSymbol(trimmed);
  if (directSymbol) {
    const quote = await yahooFinance.quote(directSymbol);
    if (quote.shortName) {
      return [
        {
          symbol: directSymbol,
          name: quote.shortName,
          exchange: JPX_EXCHANGE,
        },
      ];
    }
  }

  const { quotes = [] } = await yahooFinance.search(trimmed, {
    quotesCount: 10,
    newsCount: 0,
  });

  const results: StockSearchResult[] = [];
  const seen = new Set<string>();

  if (/^\d{4}$/.test(trimmed)) {
    const preferred = pickJapaneseQuote(quotes);
    if (preferred) {
      results.push(preferred);
      seen.add(preferred.symbol);
    }
  }

  for (const item of quotes) {
    if (!isSearchQuoteLike(item)) continue;
    if (!item.symbol || !item.shortname || seen.has(item.symbol)) continue;
    if (item.exchange !== JPX_EXCHANGE && !item.symbol.endsWith(".T")) continue;

    results.push({
      symbol: item.symbol,
      name: item.shortname,
      exchange: item.exchange ?? "",
    });
    seen.add(item.symbol);
  }

  return results.slice(0, 8);
}

export async function fetchStockQuote(symbol: string): Promise<StockQuote> {
  const normalized =
    normalizeJapaneseSymbol(symbol) ?? symbol.trim().toUpperCase();

  const [quote, summary] = await Promise.all([
    yahooFinance.quote(normalized),
    yahooFinance.quoteSummary(normalized, {
      modules: ["summaryDetail", "price"],
    }),
  ]);

  const dividendPerShare =
    summary.summaryDetail?.dividendRate ??
    summary.summaryDetail?.trailingAnnualDividendRate ??
    quote.trailingAnnualDividendRate ??
    null;

  const price =
    quote.regularMarketPrice ?? summary.price?.regularMarketPrice ?? null;

  return {
    symbol: normalized,
    name: quote.shortName ?? quote.longName ?? normalized,
    price: price ?? null,
    dividendPerShare:
      dividendPerShare !== undefined && dividendPerShare !== null
        ? dividendPerShare
        : null,
    currency: quote.currency ?? "JPY",
    fetchedAt: new Date().toISOString(),
  };
}
