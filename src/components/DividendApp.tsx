"use client";

import type { StockQuote, StockSearchResult } from "@/lib/stock/types";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type Holding = {
  id: string;
  symbol: string;
  name: string;
  shares: number;
  dividendPerShare: number;
  stockPrice: number | null;
  fetchedAt: string | null;
};

// 保有銘柄を表す型情報（ID、銘柄コード、保有数、配当など）

// 日本円表示用のフォーマッタ（例: ¥1,234）
const yen = new Intl.NumberFormat("ja-JP", {
  style: "currency",
  currency: "JPY",
  maximumFractionDigits: 0,
});

/**
 * 年間配当を計算するヘルパー
 * @param shares 保有株数
 * @param dividendPerShare 1株あたり配当（円）
 * @returns 年間配当（円）
 */
function calcAnnualDividend(shares: number, dividendPerShare: number) {
  return shares * dividendPerShare;
}

// 取得日時の ISO 文字列を日本ロケールの見やすい形式に変換する
function formatFetchedAt(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// APIレスポンスからエラーメッセージを取り出す。JSONパース失敗時はフォールバックを返す
async function readError(response: Response, fallback: string) {
  const data = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return data?.error ?? fallback;
}

/**
 * 配当管理アプリのメインコンポーネント
 * - 銘柄検索、株価・配当の取得、保有銘柄の追加/削除/再取得を提供する
 */
export default function DividendApp() {
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [symbolQuery, setSymbolQuery] = useState("");
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<StockSearchResult[]>([]);
  const [name, setName] = useState("");
  const [shares, setShares] = useState("");
  const [dividendPerShare, setDividendPerShare] = useState("");
  const [stockPrice, setStockPrice] = useState<number | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isFetchingQuote, setIsFetchingQuote] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const previewAnnual = useMemo(() => {
    const s = Number(shares);
    const d = Number(dividendPerShare);
    if (!shares || !dividendPerShare || s <= 0 || d < 0) return null;
    return calcAnnualDividend(s, d);
  }, [shares, dividendPerShare]);

  const totalAnnual = useMemo(
    () =>
      holdings.reduce(
        (sum, h) => sum + calcAnnualDividend(h.shares, h.dividendPerShare),
        0,
      ),
    [holdings],
  );

  useEffect(() => {
  const saved = localStorage.getItem("holdings");

  if (saved) {
    setHoldings(JSON.parse(saved));
  }
}, []);

  useEffect(() => {
  localStorage.setItem(
    "holdings",
    JSON.stringify(holdings)
  );
}, [holdings]);
  /**
   * API から取得した `StockQuote` をフォームと表示用の state に適用する。
   * 手順:
   * 1. `selectedSymbol` に生のシンボル（例: "7203.T"）を保存
   * 2. 表示用の `symbolQuery` は末尾の ".T" を取り除いた値にする
   * 3. 銘柄名・株価・取得時刻をそれぞれの state にセット
   * 4. 配当が存在する場合は `dividendPerShare` を文字列化してフォーム入力にセット
   * - 文字列化する理由: フォームの入力は文字列として扱うため
   */
  const applyQuote = useCallback((quote: StockQuote) => {
    setSelectedSymbol(quote.symbol);
    setSymbolQuery(quote.symbol.replace(".T", ""));
    setName(quote.name);
    setStockPrice(quote.price);
    setFetchedAt(quote.fetchedAt);
    if (quote.dividendPerShare !== null) {
      setDividendPerShare(String(quote.dividendPerShare));
    }
  }, []);

  const fetchQuote = useCallback(
    async (symbol: string) => {
      setIsFetchingQuote(true);
      setFetchError(null);
      // フェッチ処理の流れ:
      // 1. API を叩く（`/api/stock/quote?symbol=...`）
      // 2. ステータスが OK でなければ `readError` でエラーメッセージを取得して例外を投げる
      // 3. JSON をパースして `StockQuote` 型として扱う
      // 4. 取得した quote を `applyQuote` で state に反映
      // 5. エラー発生時は `fetchError` にメッセージをセット
      // 6. 最後にローディングフラグ `isFetchingQuote` を false に戻す
      try {
        const response = await fetch(
          `/api/stock/quote?symbol=${encodeURIComponent(symbol)}`,
        );
        if (!response.ok) {
          throw new Error(await readError(response, "取得に失敗しました"));
        }
        const quote = (await response.json()) as StockQuote;
        applyQuote(quote);
        return quote;
      } catch (error) {
        setFetchError(
          error instanceof Error ? error.message : "取得に失敗しました",
        );
        return null;
      } finally {
        setIsFetchingQuote(false);
      }
    },
    [applyQuote],
  );

  useEffect(() => {
    const query = symbolQuery.trim();
    if (!query || query.length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const response = await fetch(
          `/api/stock/search?q=${encodeURIComponent(query)}`,
        );
        if (!response.ok) return;
        const data = (await response.json()) as { results: StockSearchResult[] };
        setSearchResults(data.results);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [symbolQuery]);

  function selectSearchResult(result: StockSearchResult) {
    // 検索結果が選択されたときの処理
    // - 選択されたシンボルと銘柄名をフォームにセット
    // - 検索結果リストをクリア
    // - 選択シンボルで即時に `fetchQuote` を叩いて詳細を補完する
    setSelectedSymbol(result.symbol);
    setSymbolQuery(result.symbol.replace(".T", ""));
    setName(result.name);
    setSearchResults([]);
    void fetchQuote(result.symbol);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const shareCount = Number(shares);
    const perShare = Number(dividendPerShare);
    // フォーム送信時の処理:
    // 1. 入力検証（銘柄名が空でないか、保有数が正、配当が負でないか）
    // 2. 新しい保有情報を `holdings` に追加（ID はランダム UUID）
    // 3. フォーム状態を初期化して入力欄をクリア
    if (!trimmedName || shareCount <= 0 || perShare < 0) return;

    setHoldings((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        symbol: selectedSymbol ?? symbolQuery.trim(),
        name: trimmedName,
        shares: shareCount,
        dividendPerShare: perShare,
        stockPrice,
        fetchedAt,
      },
    ]);

    setSymbolQuery("");
    setSelectedSymbol(null);
    setName("");
    setShares("");
    setDividendPerShare("");
    setStockPrice(null);
    setFetchedAt(null);
    setFetchError(null);
    setSearchResults([]);
  }

  function removeHolding(id: string) {
    // 指定した ID の保有銘柄を削除する
    setHoldings((prev) => prev.filter((h) => h.id !== id));
  }

  async function refreshHolding(holding: Holding) {
    // 個別保有銘柄を再取得して、該当項目のみ更新する
    // - `refreshingId` をセットしてボタンのローディング表示に利用
    // - API から最新の quote を取得し、該当の保有アイテムだけを書き換える
    // - 配当が null の場合は既存の値を保持する（`??` でフォールバック）
    if (!holding.symbol) return;
    setRefreshingId(holding.id);
    try {
      const response = await fetch(
        `/api/stock/quote?symbol=${encodeURIComponent(holding.symbol)}`,
      );
      if (!response.ok) return;
      const quote = (await response.json()) as StockQuote;
      setHoldings((prev) =>
        prev.map((item) =>
          item.id === holding.id
            ? {
                ...item,
                name: quote.name,
                stockPrice: quote.price,
                dividendPerShare:
                  quote.dividendPerShare ?? item.dividendPerShare,
                fetchedAt: quote.fetchedAt,
              }
            : item,
        ),
      );
    } finally {
      setRefreshingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-10 text-center">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-4 py-1.5 text-sm font-medium text-emerald-700 ring-1 ring-emerald-500/20">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          配当管理
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          年間配当をかんたん計算
        </h1>
        <p className="mt-3 text-slate-600">
          証券コードから株価・配当を自動取得し、年間配当額を計算します
        </p>
      </header>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-200/50 sm:p-8">
        <h2 className="mb-6 text-lg font-semibold text-slate-900">銘柄を追加</h2>
        <form onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
          <div className="relative sm:col-span-2">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-700">
                証券コード
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={symbolQuery}
                  onChange={(e) => {
                    setSymbolQuery(e.target.value);
                    setSelectedSymbol(null);
                    setFetchError(null);
                  }}
                  placeholder="例: 7203"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                />
                <button
                  type="button"
                  onClick={() => void fetchQuote(symbolQuery)}
                  disabled={!symbolQuery.trim() || isFetchingQuote}
                  className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isFetchingQuote ? "取得中..." : "株価・配当を取得"}
                </button>
              </div>
            </label>

            {isSearching && (
              <p className="mt-2 text-sm text-slate-500">銘柄を検索中...</p>
            )}

            {searchResults.length > 0 && (
              <ul className="absolute z-10 mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                {searchResults.map((result) => (
                  <li key={result.symbol}>
                    <button
                      type="button"
                      onClick={() => selectSearchResult(result)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-emerald-50"
                    >
                      <span>
                        <span className="font-medium text-slate-900">
                          {result.name}
                        </span>
                        <span className="ml-2 text-sm text-slate-500">
                          {result.symbol.replace(".T", "")}
                        </span>
                      </span>
                      <span className="text-xs text-slate-400">
                        {result.exchange}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {fetchError && (
              <p className="mt-2 text-sm text-red-600">{fetchError}</p>
            )}
          </div>

          <label className="block sm:col-span-2">
            <span className="mb-2 block text-sm font-medium text-slate-700">
              銘柄名
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="取得ボタンで自動入力、または手入力"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
              required
            />
          </label>

          {stockPrice !== null && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 sm:col-span-2">
              <p className="text-sm font-medium text-slate-600">現在株価</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {yen.format(stockPrice)}
              </p>
              {fetchedAt && (
                <p className="mt-1 text-xs text-slate-500">
                  取得: {formatFetchedAt(fetchedAt)}
                </p>
              )}
            </div>
          )}

          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-700">
              保有株数
            </span>
            <input
              type="number"
              min="1"
              step="1"
              value={shares}
              onChange={(e) => setShares(e.target.value)}
              placeholder="100"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
              required
            />
          </label>

          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-700">
              1株配当（円）
            </span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={dividendPerShare}
              onChange={(e) => setDividendPerShare(e.target.value)}
              placeholder="自動取得または手入力"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
              required
            />
          </label>

          <div className="rounded-xl bg-emerald-50 px-4 py-4 sm:col-span-2">
            <p className="text-sm font-medium text-emerald-800">
              年間配当額（プレビュー）
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
              {previewAnnual !== null ? yen.format(previewAnnual) : "—"}
            </p>
            {previewAnnual !== null && shares && dividendPerShare && (
              <p className="mt-1 text-xs text-emerald-700/70">
                {Number(shares).toLocaleString("ja-JP")} 株 ×{" "}
                {Number(dividendPerShare).toLocaleString("ja-JP")} 円
              </p>
            )}
          </div>

          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-600/25 transition hover:bg-emerald-700 active:scale-[0.98] sm:col-span-2"
          >
            銘柄を登録
          </button>
        </form>
      </section>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">登録済み銘柄</h2>
          <p className="text-sm text-slate-500">{holdings.length} 件</p>
        </div>

        {holdings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center">
            <p className="text-slate-500">まだ銘柄が登録されていません</p>
            <p className="mt-1 text-sm text-slate-400">
              証券コードを入力して株価・配当を取得してください
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {holdings.map((holding) => {
              const annual = calcAnnualDividend(
                holding.shares,
                holding.dividendPerShare,
              );
              return (
                <li
                  key={holding.id}
                  className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-slate-900">
                          {holding.name}
                        </h3>
                        {holding.symbol && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {holding.symbol.replace(".T", "")}
                          </span>
                        )}
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                        <div>
                          <dt className="text-slate-500">現在株価</dt>
                          <dd className="font-medium tabular-nums text-slate-800">
                            {holding.stockPrice !== null
                              ? yen.format(holding.stockPrice)
                              : "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">保有株数</dt>
                          <dd className="font-medium tabular-nums text-slate-800">
                            {holding.shares.toLocaleString("ja-JP")} 株
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">1株配当</dt>
                          <dd className="font-medium tabular-nums text-slate-800">
                            {holding.dividendPerShare.toLocaleString("ja-JP")}{" "}
                            円
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">年間配当額</dt>
                          <dd className="text-lg font-bold tabular-nums text-emerald-700">
                            {yen.format(annual)}
                          </dd>
                        </div>
                      </dl>
                      {holding.fetchedAt && (
                        <p className="mt-2 text-xs text-slate-400">
                          最終取得: {formatFetchedAt(holding.fetchedAt)}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col gap-2">
                      {holding.symbol && (
                        <button
                          type="button"
                          onClick={() => void refreshHolding(holding)}
                          disabled={refreshingId === holding.id}
                          className="rounded-lg px-3 py-1.5 text-sm text-emerald-600 transition hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {refreshingId === holding.id ? "更新中..." : "再取得"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeHolding(holding.id)}
                        className="rounded-lg px-3 py-1.5 text-sm text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                        aria-label={`${holding.name} を削除`}
                      >
                        削除
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {holdings.length > 0 && (
        <section className="mt-8 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-6 text-white shadow-xl shadow-emerald-900/20 sm:p-8">
          <p className="text-sm font-medium text-emerald-100">合計年間配当額</p>
          <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight">
            {yen.format(totalAnnual)}
          </p>
          <p className="mt-2 text-sm text-emerald-100/80">
            {holdings.length} 銘柄の合計
          </p>
        </section>
      )}

      <p className="mt-8 text-center text-xs text-slate-400">
        株価・配当データは Yahoo Finance から取得しています（参考値）
      </p>
    </div>
  );
}
