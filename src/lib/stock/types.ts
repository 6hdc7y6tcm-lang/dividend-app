export type StockSearchResult = {
  symbol: string;
  name: string;
  exchange: string;
};

export type StockQuote = {
  symbol: string;
  name: string;
  price: number | null;
  dividendPerShare: number | null;
  currency: string;
  fetchedAt: string;
};
