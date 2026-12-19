import { createServerFn } from "@tanstack/react-start";

export const getMarks = createServerFn({ method: "GET" }).handler(async () => {
  const out = { binance: 0, bitget: 0 };
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT", {
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const json = (await res.json()) as { price?: string };
      out.binance = Number(json.price) || 0;
    }
  } catch {
    /* public ticker optional */
  }
  try {
    const res = await fetch("https://api.bitget.com/api/v2/spot/market/tickers?symbol=BTCUSDT", {
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: { lastPr?: string }[] };
      out.bitget = Number(json.data?.[0]?.lastPr) || 0;
    }
  } catch {
    /* public ticker optional */
  }
  return out;
});
