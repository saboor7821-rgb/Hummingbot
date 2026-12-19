import { n as TSS_SERVER_FUNCTION, t as createServerFn } from "./ssr.mjs";
// node_modules/.nitro/vite/services/ssr/assets/marks.functions-BxRQzbRO.js
var createServerRpc = (serverFnMeta, splitImportFn) => {
	const url = "/_serverFn/" + serverFnMeta.id;
	return Object.assign(splitImportFn, {
		url,
		serverFnMeta,
		[TSS_SERVER_FUNCTION]: true
	});
};
var getMarks_createServerFn_handler = createServerRpc({
	id: "f241ec5e8fb13d7a2c72d23d567007d80f0c4035a45ed96cba8575339d13065a",
	name: "getMarks",
	filename: "src/lib/marks.functions.ts"
}, (opts) => getMarks.__executeServer(opts));
var getMarks = createServerFn({ method: "GET" }).handler(getMarks_createServerFn_handler, async () => {
	const out = {
		binance: 0,
		bitget: 0
	};
	try {
		const res = await fetch("https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT", { signal: AbortSignal.timeout(4e3) });
		if (res.ok) {
			const json = await res.json();
			out.binance = Number(json.price) || 0;
		}
	} catch {}
	try {
		const res = await fetch("https://api.bitget.com/api/v2/spot/market/tickers?symbol=BTCUSDT", { signal: AbortSignal.timeout(4e3) });
		if (res.ok) {
			const json = await res.json();
			out.bitget = Number(json.data?.[0]?.lastPr) || 0;
		}
	} catch {}
	return out;
});
export { getMarks_createServerFn_handler };
