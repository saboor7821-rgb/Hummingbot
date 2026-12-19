import { i as __toESM } from "../_runtime.mjs";
import { d as require_jsx_runtime, f as require_react } from "../_libs/@tanstack/react-router+[...].mjs";
import { a as ResponsiveContainer, i as Area, n as YAxis, o as Tooltip, r as XAxis, t as AreaChart } from "../_libs/recharts+[...].mjs";
import { i as Activity, n as ShieldAlert, r as Layers } from "../_libs/lucide-react.mjs";
import { n as TSS_SERVER_FUNCTION, r as getServerFnById, t as createServerFn } from "./ssr.mjs";
// node_modules/.nitro/vite/services/ssr/assets/routes-CgT9u0_6.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var px = (n) => Math.round(n * 10) / 10;
var qty = (n) => Math.round(n * 1e3) / 1e3;
function depth(venue) {
	return venue === "binance" ? 1 : .68;
}
function makeBook(mid, venue) {
	const spread = venue === "binance" ? .4 : .8;
	const d = depth(venue);
	const bids = [];
	const asks = [];
	let b = mid - spread / 2;
	let a = mid + spread / 2;
	for (let i = 0; i < 14; i++) {
		const wobble = .55 + Math.random() * 1.8;
		bids.push({
			price: px(b),
			size: qty((.35 + Math.random() * 1.6) * d * (1 + i * .18) * wobble)
		});
		asks.push({
			price: px(a),
			size: qty((.35 + Math.random() * 1.6) * d * (1 + i * .18) * (2.1 - wobble * .4))
		});
		b -= .4 + Math.random() * 1.1;
		a += .4 + Math.random() * 1.1;
	}
	return {
		bids,
		asks
	};
}
function cloneBook(book) {
	return {
		bids: book.bids.map((l) => ({ ...l })),
		asks: book.asks.map((l) => ({ ...l }))
	};
}
function walk(book, side, size, limit) {
	const next = cloneBook(book);
	const levels = side === "buy" ? next.asks : next.bids;
	let left = size;
	let notion = 0;
	let filled = 0;
	for (const lvl of levels) {
		if (left <= 5e-4) break;
		if (limit != null) {
			if (side === "buy" && lvl.price > limit + 1e-9) break;
			if (side === "sell" && lvl.price < limit - 1e-9) break;
		}
		const take = Math.min(left, lvl.size);
		lvl.size = qty(lvl.size - take);
		left -= take;
		filled += take;
		notion += take * lvl.price;
	}
	next.asks = next.asks.filter((l) => l.size > .001);
	next.bids = next.bids.filter((l) => l.size > .001);
	return {
		avg: filled > 0 ? notion / filled : 0,
		filled: qty(filled),
		book: next
	};
}
function vwapWeights(n) {
	const raw = Array.from({ length: n }, (_, i) => {
		const u = ((n === 1 ? .5 : i / (n - 1)) - .5) * 2;
		return .55 + 1.35 * u * u;
	});
	const s = raw.reduce((a, b) => a + b, 0);
	return raw.map((w) => w / s);
}
function explode(pieces, maxClip) {
	const out = [];
	for (const p of pieces) {
		let left = p.qty;
		const cap = Math.max(.01, maxClip);
		while (left > cap + 5e-4) {
			out.push({
				qty: qty(cap),
				venue: p.venue
			});
			left -= cap;
		}
		if (left > 5e-4) out.push({
			qty: qty(left),
			venue: p.venue
		});
	}
	return out;
}
function createDesk(binanceMid, bitgetMid) {
	const b = binanceMid > 1e3 ? binanceMid : 97240;
	const g = bitgetMid > 1e3 ? bitgetMid : b + (Math.random() - .5) * 2;
	return {
		simMs: 0,
		mids: {
			binance: px(b),
			bitget: px(g)
		},
		books: {
			binance: makeBook(b, "binance"),
			bitget: makeBook(g, "bitget")
		},
		parent: null,
		status: "idle",
		tapeVol: 0
	};
}
function arm(desk, ticket) {
	const venues = ticket.venue === "both" ? ["binance", "bitget"] : [ticket.venue];
	const arrival = venues.reduce((s, v) => s + desk.mids[v], 0) / venues.length;
	const n = Math.max(4, Math.min(48, Math.round(ticket.slices)));
	const weights = ticket.algo === "vwap" ? vwapWeights(n) : Array.from({ length: n }, () => 1 / n);
	const pieces = [];
	weights.forEach((w, i) => {
		const venue = venues[i % venues.length];
		pieces.push({
			qty: qty(ticket.total * w),
			venue
		});
	});
	let exploded = explode(pieces, ticket.maxClip);
	if (ticket.venue === "both") exploded = exploded.map((p, i) => ({
		...p,
		venue: i % 2 === 0 ? "binance" : "bitget"
	}));
	const durationMs = Math.max(1, ticket.minutes) * 6e4;
	const children = exploded.map((p, i) => ({
		id: i + 1,
		dueMs: Math.round((i + .15) / exploded.length * durationMs),
		qty: p.qty,
		venue: p.venue,
		filled: 0,
		avg: 0,
		role: "—",
		status: "scheduled"
	}));
	const primary = ticket.venue === "bitget" ? "bitget" : "binance";
	const bookForNaive = ticket.venue === "both" ? mergeBooks(desk.books.binance, desk.books.bitget) : desk.books[primary];
	const limit = ticket.side === "buy" ? arrival * (1 + ticket.limitBps / 1e4) : arrival * (1 - ticket.limitBps / 1e4);
	const naive = walk(bookForNaive, ticket.side, ticket.total, limit);
	const naiveAvg = naive.filled > 0 ? naive.avg : arrival;
	const naiveBps = ticket.side === "buy" ? (naiveAvg - arrival) / arrival * 1e4 : (arrival - naiveAvg) / arrival * 1e4;
	return {
		...desk,
		simMs: 0,
		tapeVol: 0,
		status: "live",
		parent: {
			venue: ticket.venue,
			side: ticket.side,
			algo: ticket.algo,
			total: ticket.total,
			durationMs,
			aggression: ticket.aggression,
			limitBps: ticket.limitBps,
			arrivalMid: arrival,
			naiveAvg,
			naiveBps,
			children,
			fills: []
		}
	};
}
function mergeBooks(a, b) {
	return {
		bids: [...a.bids, ...b.bids].sort((x, y) => y.price - x.price),
		asks: [...a.asks, ...b.asks].sort((x, y) => x.price - y.price)
	};
}
function drift(mid) {
	return px(mid + (Math.random() - .5) * mid * 8e-5);
}
function replenish(book, mid, venue) {
	const next = cloneBook(book);
	const d = depth(venue);
	while (next.bids.length < 12) {
		const last = next.bids[next.bids.length - 1]?.price ?? mid - 1;
		next.bids.push({
			price: px(last - .5 - Math.random()),
			size: qty((.4 + Math.random() * 1.5) * d)
		});
	}
	while (next.asks.length < 12) {
		const last = next.asks[next.asks.length - 1]?.price ?? mid + 1;
		next.asks.push({
			price: px(last + .5 + Math.random()),
			size: qty((.4 + Math.random() * 1.5) * d)
		});
	}
	const touch = .05 + Math.random() * .25 * d;
	if (next.bids[0]) next.bids[0].size = qty(next.bids[0].size + touch);
	if (next.asks[0]) next.asks[0].size = qty(next.asks[0].size + touch * .9);
	next.bids[0].price = px(Math.min(next.bids[0].price, mid - .2));
	next.asks[0].price = px(Math.max(next.asks[0].price, mid + .2));
	return next;
}
function limitPx(parent) {
	const bps = parent.limitBps;
	return parent.side === "buy" ? parent.arrivalMid * (1 + bps / 1e4) : parent.arrivalMid * (1 - bps / 1e4);
}
function workChild(desk, child, parent) {
	const venue = child.venue;
	let book = desk.books[venue];
	const lim = limitPx(parent);
	const fills = [];
	let filled = 0;
	let notion = 0;
	let maker = 0;
	let taker = 0;
	const hit = (price, q, role) => {
		const take = qty(Math.min(q, child.qty - filled));
		if (take <= 0) return;
		filled += take;
		notion += take * price;
		if (role === "maker") maker += take;
		else taker += take;
		fills.push({
			t: desk.simMs,
			venue,
			price,
			qty: take,
			childId: child.id,
			role
		});
	};
	if (parent.aggression === "aggressive") {
		const res = walk(book, parent.side, child.qty, lim);
		book = res.book;
		if (res.filled > 0) hit(res.avg, res.filled, "taker");
	} else if (parent.aggression === "neutral") {
		const half = child.qty * .55;
		const touch = parent.side === "buy" ? book.bids[0] : book.asks[0];
		if (touch) hit(touch.price, half, "maker");
		const res = walk(book, parent.side, child.qty - filled, lim);
		book = res.book;
		if (res.filled > 0) hit(res.avg, res.filled, "taker");
	} else {
		const touch = parent.side === "buy" ? book.bids[0] : book.asks[0];
		if (touch) {
			if (parent.side === "buy" ? touch.price <= lim + 1e-9 : touch.price >= lim - 1e-9) hit(touch.price, child.qty * (.72 + Math.random() * .28), "maker");
		}
	}
	const nextChild = {
		...child,
		filled: qty(filled),
		avg: filled > 0 ? notion / filled : 0,
		role: maker > 0 && taker > 0 ? "mixed" : taker > 0 ? "taker" : maker > 0 ? "maker" : "—",
		status: "done"
	};
	return {
		desk: {
			...desk,
			books: {
				...desk.books,
				[venue]: book
			}
		},
		child: nextChild,
		fills
	};
}
function tick(desk, dt) {
	let mids = {
		binance: drift(desk.mids.binance),
		bitget: drift(desk.mids.bitget)
	};
	mids = {
		binance: mids.binance,
		bitget: px(mids.binance + (mids.bitget - mids.binance) * .35 + (Math.random() - .5) * .4)
	};
	let next = {
		...desk,
		simMs: desk.simMs + dt,
		mids,
		books: {
			binance: replenish(desk.books.binance, mids.binance, "binance"),
			bitget: replenish(desk.books.bitget, mids.bitget, "bitget")
		},
		tapeVol: desk.tapeVol + (.15 + Math.random() * .9)
	};
	if (!next.parent || next.status !== "live") return next;
	const parent = next.parent;
	const children = parent.children.map((c) => ({ ...c }));
	const fills = [...parent.fills];
	for (let i = 0; i < children.length; i++) {
		const c = children[i];
		if (c.status === "done") continue;
		if (next.simMs + 1 < c.dueMs) continue;
		const worked = workChild(next, c, parent);
		next = worked.desk;
		children[i] = worked.child;
		fills.push(...worked.fills);
	}
	const allDone = children.every((c) => c.status === "done") || next.simMs >= parent.durationMs + 400;
	if (next.simMs >= parent.durationMs && children.some((c) => c.status !== "done")) for (let i = 0; i < children.length; i++) {
		if (children[i].status === "done") continue;
		const forced = {
			...parent,
			aggression: "aggressive"
		};
		const worked = workChild(next, children[i], forced);
		next = worked.desk;
		children[i] = worked.child;
		fills.push(...worked.fills);
	}
	const done = children.every((c) => c.status === "done");
	return {
		...next,
		status: done || allDone ? "done" : "live",
		parent: {
			...parent,
			children,
			fills
		}
	};
}
function stats(parent) {
	if (!parent) return {
		filled: 0,
		avg: 0,
		bps: 0,
		saved: 0,
		maker: 0,
		maxClip: 0,
		participation: 0
	};
	let filled = 0;
	let notion = 0;
	let maker = 0;
	let maxClip = 0;
	for (const f of parent.fills) {
		filled += f.qty;
		notion += f.qty * f.price;
		if (f.role === "maker") maker += f.qty;
		if (f.qty > maxClip) maxClip = f.qty;
	}
	for (const c of parent.children) {
		if (c.qty > maxClip && c.status === "scheduled") {}
		if (c.qty > maxClip) maxClip = c.qty;
	}
	const avg = filled > 0 ? notion / filled : 0;
	const bps = filled === 0 ? 0 : parent.side === "buy" ? (avg - parent.arrivalMid) / parent.arrivalMid * 1e4 : (parent.arrivalMid - avg) / parent.arrivalMid * 1e4;
	return {
		filled,
		avg,
		bps,
		saved: parent.naiveBps - bps,
		maker: filled > 0 ? maker / filled : 0,
		maxClip,
		participation: 0
	};
}
function fmtPx(n) {
	return n.toLocaleString("en-US", {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1
	});
}
function fmtQty(n) {
	return n.toLocaleString("en-US", {
		minimumFractionDigits: 3,
		maximumFractionDigits: 3
	});
}
function fmtBps(n) {
	return `${n > .05 ? "+" : n < -.05 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
}
var createSsrRpc = (functionId) => {
	const url = "/_serverFn/" + functionId;
	const serverFnMeta = { id: functionId };
	const fn = async (...args) => {
		return (await getServerFnById(functionId, { origin: "server" }))(...args);
	};
	return Object.assign(fn, {
		url,
		serverFnMeta,
		[TSS_SERVER_FUNCTION]: true
	});
};
var getMarks = createServerFn({ method: "GET" }).handler(createSsrRpc("f241ec5e8fb13d7a2c72d23d567007d80f0c4035a45ed96cba8575339d13065a"));
var emptyTicket = () => ({
	venue: "both",
	side: "buy",
	algo: "twap",
	total: 18,
	minutes: 12,
	slices: 16,
	aggression: "neutral",
	limitBps: 12,
	maxClip: .45
});
function clock(ms) {
	const s = Math.max(0, Math.floor(ms / 1e3));
	return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}
function BookCol({ name, book, mid, accent }) {
	const asks = [...book.asks].slice(0, 8).reverse();
	const bids = book.bids.slice(0, 8);
	const max = Math.max(.2, ...asks.map((l) => l.size), ...bids.map((l) => l.size));
	const row = (price, size, tone) => {
		const pct = Math.min(100, size / max * 100);
		return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "relative grid grid-cols-[1fr_auto] gap-2 px-2 py-1 font-mono text-xs",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "absolute inset-y-0 right-0 opacity-25",
					style: {
						width: `${pct}%`,
						background: tone === "bid" ? "var(--color-bid)" : "var(--color-ask)"
					}
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: tone === "bid" ? "text-bid relative" : "text-ask relative",
					children: fmtPx(price)
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "text-fg relative",
					children: fmtQty(size)
				})
			]
		}, `${tone}-${price}`);
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
		className: "rounded-xl border border-line bg-surface",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
				className: "flex items-center justify-between border-b border-line px-3 py-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "text-xs tracking-wide text-muted uppercase",
					children: name
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-mono text-sm text-fg",
					children: fmtPx(mid)
				})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "rounded-full px-2 py-1 text-xs",
					style: {
						background: accent,
						color: "var(--color-amber-ink)"
					},
					children: name === "Binance" ? "deeper" : "wider"
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid grid-cols-[1fr_auto] px-2 pt-2 text-[10px] tracking-wide text-muted uppercase",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Price" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Size BTC" })]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: asks.map((l) => row(l.price, l.size, "ask")) }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "mx-2 my-1 border-t border-line" }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: bids.map((l) => row(l.price, l.size, "bid")) })
		]
	});
}
function DeskApp() {
	const [desk, setDesk] = (0, import_react.useState)(() => createDesk(97240, 97241.2));
	const [ticket, setTicket] = (0, import_react.useState)(emptyTicket);
	const [markNote, setMarkNote] = (0, import_react.useState)("Synthetic book until a public mark arrives");
	const [running, setRunning] = (0, import_react.useState)(false);
	(0, import_react.useEffect)(() => {
		let cancel = false;
		getMarks().then((m) => {
			if (cancel) return;
			if (m.binance > 1e3) {
				setDesk((d) => d.status === "idle" ? createDesk(m.binance, m.bitget > 1e3 ? m.bitget : m.binance + .6) : d);
				setMarkNote(m.bitget > 1e3 ? "Seeded from Binance and Bitget public last prices. Execution stays on the paper book." : "Seeded from the Binance public last. Bitget book is offset locally. No live orders.");
			}
		}).catch(() => {
			if (!cancel) setMarkNote("Public marks unreachable. Using a synthetic BTC book.");
		});
		return () => {
			cancel = true;
		};
	}, []);
	(0, import_react.useEffect)(() => {
		if (!running) return;
		const id = window.setInterval(() => {
			setDesk((d) => {
				if (d.status !== "live") return d;
				const next = tick(d, 1e4);
				if (next.status === "done") setRunning(false);
				return next;
			});
		}, 250);
		return () => window.clearInterval(id);
	}, [running]);
	const s = stats(desk.parent);
	const parent = desk.parent;
	const progress = parent ? Math.min(1, desk.simMs / parent.durationMs) : 0;
	const chart = (0, import_react.useMemo)(() => {
		if (!parent) return [];
		let cum = 0;
		return parent.fills.map((f, i) => {
			cum += f.qty;
			return {
				i: i + 1,
				cum: Math.round(cum * 1e3) / 1e3,
				price: Math.round(f.price * 10) / 10
			};
		});
	}, [parent]);
	const set = (key, value) => setTicket((t) => ({
		...t,
		[key]: value
	}));
	const start = () => {
		const total = Math.min(80, Math.max(.5, ticket.total));
		const clip = Math.min(total, Math.max(.05, ticket.maxClip));
		const next = arm(desk, {
			...ticket,
			total,
			maxClip: clip
		});
		setDesk(next);
		setRunning(true);
	};
	const reset = () => {
		setRunning(false);
		setDesk((d) => createDesk(d.mids.binance, d.mids.bitget));
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "min-h-screen bg-bg text-fg",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("header", {
			className: "border-b border-line px-4 py-4 md:px-6",
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs tracking-[0.18em] text-amber uppercase",
						children: "Paper execution"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
						className: "text-2xl font-semibold tracking-tight",
						children: "SliceDesk"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "max-w-xl text-sm text-muted",
						children: "TWAP and VWAP parent orders broken into clips smaller than the touch, routed across Binance and Bitget style books."
					})
				] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "max-w-sm text-xs text-muted",
					children: markNote
				})]
			})
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "mx-auto grid max-w-6xl gap-4 px-4 py-4 md:px-6 lg:grid-cols-[280px_1fr]",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
				className: "flex flex-col gap-3 rounded-xl border border-line bg-surface p-4",
				onSubmit: (e) => {
					e.preventDefault();
					if (!running) start();
				},
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-center gap-2 text-sm font-medium",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Layers, { className: "size-4 text-amber" }), "Parent order"]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: "Venue",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Seg, {
							value: ticket.venue,
							options: [
								["binance", "Binance"],
								["bitget", "Bitget"],
								["both", "Split"]
							],
							onChange: (v) => set("venue", v)
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: "Side",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Seg, {
							value: ticket.side,
							options: [["buy", "Buy"], ["sell", "Sell"]],
							onChange: (v) => set("side", v)
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: "Schedule",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Seg, {
							value: ticket.algo,
							options: [["twap", "TWAP"], ["vwap", "VWAP"]],
							onChange: (v) => set("algo", v)
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: "Aggression",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Seg, {
							value: ticket.aggression,
							options: [
								["passive", "Join"],
								["neutral", "Mix"],
								["aggressive", "Cross"]
							],
							onChange: (v) => set("aggression", v)
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "grid gap-1 text-xs text-muted",
						children: ["Size BTC", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							className: "rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg",
							type: "number",
							min: .5,
							max: 80,
							step: .5,
							value: ticket.total,
							onChange: (e) => set("total", Number(e.target.value))
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "grid grid-cols-2 gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
							className: "grid gap-1 text-xs text-muted",
							children: ["Minutes", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								className: "rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg",
								type: "number",
								min: 2,
								max: 60,
								value: ticket.minutes,
								onChange: (e) => set("minutes", Number(e.target.value))
							})]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
							className: "grid gap-1 text-xs text-muted",
							children: ["Slices", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								className: "rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg",
								type: "number",
								min: 4,
								max: 40,
								value: ticket.slices,
								onChange: (e) => set("slices", Number(e.target.value))
							})]
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "grid gap-1 text-xs text-muted",
						children: ["Max clip BTC", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							className: "rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg",
							type: "number",
							min: .05,
							max: 10,
							step: .05,
							value: ticket.maxClip,
							onChange: (e) => set("maxClip", Number(e.target.value))
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "grid gap-1 text-xs text-muted",
						children: ["Limit vs arrival, bps", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							className: "rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg",
							type: "number",
							min: 2,
							max: 80,
							value: ticket.limitBps,
							onChange: (e) => set("limitBps", Number(e.target.value))
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs leading-relaxed text-muted",
						children: ticket.algo === "twap" ? "TWAP sends equal clips on a clock. A 18 BTC parent with a 0.45 clip never shows the full size." : "VWAP leans clips toward the open and close of the window, where crypto volume usually clusters."
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "submit",
						disabled: running,
						className: "mt-1 rounded-lg bg-amber px-3 py-3 text-sm font-semibold text-amber-ink disabled:opacity-50",
						children: running ? "Working the book" : "Arm parent"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: reset,
						className: "rounded-lg border border-line px-3 py-2 text-sm text-muted",
						children: "Reset book"
					})
				]
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-col gap-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
						className: "grid gap-3 sm:grid-cols-4",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
								k: "Filled",
								v: `${fmtQty(s.filled)} BTC`
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
								k: "Avg vs arrival",
								v: `${fmtBps(s.bps)} bps`
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
								k: "vs one-shot",
								v: `${fmtBps(s.saved)} bps`
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
								k: "Maker share",
								v: `${Math.round(s.maker * 100)}%`
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
						className: "rounded-xl border border-line bg-surface p-3",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "mb-2 flex items-center justify-between text-xs text-muted",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
									className: "inline-flex items-center gap-1",
									children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Activity, { className: "size-3.5 text-amber" }),
										parent ? clock(desk.simMs) : "0:00",
										" / ",
										parent ? clock(parent.durationMs) : clock(ticket.minutes * 6e4)
									]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
									parent ? parent.algo.toUpperCase() : "IDLE",
									" · ",
									Math.round(progress * 100),
									"%"
								] })]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
								className: "h-1.5 overflow-hidden rounded-full bg-bg",
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
									className: "h-full bg-amber",
									style: { width: `${progress * 100}%` }
								})
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
								className: "mt-3 h-36",
								children: chart.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ResponsiveContainer, {
									width: "100%",
									height: "100%",
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AreaChart, {
										data: chart,
										children: [
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)(XAxis, {
												dataKey: "i",
												hide: true
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)(YAxis, {
												hide: true,
												domain: ["auto", "auto"]
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Tooltip, {
												contentStyle: {
													background: "#141b24",
													border: "1px solid #2a3544",
													borderRadius: 8,
													fontSize: 12
												},
												formatter: (value, name) => [name === "cum" ? `${value} BTC` : fmtPx(Number(value)), name === "cum" ? "Filled" : "Print"]
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Area, {
												dataKey: "price",
												stroke: "#e8b84a",
												fill: "#e8b84a",
												fillOpacity: .15
											})
										]
									})
								}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "flex h-full items-center text-sm text-muted",
									children: "Prints land here once the schedule starts. Playback is sped up so a multi-minute parent finishes in the preview."
								})
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "grid gap-3 md:grid-cols-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(BookCol, {
							name: "Binance",
							book: desk.books.binance,
							mid: desk.mids.binance,
							accent: "#e8b84a"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BookCol, {
							name: "Bitget",
							book: desk.books.bitget,
							mid: desk.mids.bitget,
							accent: "#8b9aab"
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
						className: "rounded-xl border border-line bg-surface",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
							className: "flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "Child schedule" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
								"Largest clip ",
								fmtQty(s.maxClip || ticket.maxClip),
								" BTC",
								parent ? ` of ${fmtQty(parent.total)}` : ""
							] })]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "max-h-64 overflow-auto",
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("table", {
								className: "w-full text-left text-xs",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("thead", {
									className: "sticky top-0 bg-surface text-muted",
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("tr", { children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "#"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "When"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "Venue"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "Clip"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "Fill"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
											className: "px-3 py-2 font-medium",
											children: "Role"
										})
									] })
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("tbody", {
									className: "font-mono",
									children: [(parent?.children ?? []).slice(0, 24).map((c) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("tr", {
										className: "border-t border-line",
										children: [
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5",
												children: c.id
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5",
												children: clock(c.dueMs)
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5 capitalize",
												children: c.venue
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5",
												children: fmtQty(c.qty)
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5",
												children: c.status === "done" ? `${fmtQty(c.filled)} @ ${c.avg ? fmtPx(c.avg) : "—"}` : "queued"
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
												className: "px-3 py-1.5",
												children: c.role
											})
										]
									}, c.id)), !parent && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tr", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "px-3 py-4 text-muted",
										colSpan: 6,
										children: "Arm a parent to build the hidden schedule."
									}) })]
								})]
							})
						})]
					}),
					parent && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "flex items-start gap-2 text-xs text-muted",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ShieldAlert, { className: "mt-0.5 size-3.5 shrink-0 text-amber" }),
							"One-shot market of ",
							fmtQty(parent.total),
							" BTC would have paid about ",
							fmtBps(parent.naiveBps),
							" bps through this book (avg ",
							fmtPx(parent.naiveAvg),
							"). Slicing keeps each print near the touch. This desk does not send orders to Binance or Bitget."
						]
					})
				]
			})]
		})]
	});
}
function Field({ label, children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "grid gap-1",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
			className: "text-xs text-muted",
			children: label
		}), children]
	});
}
function Seg({ value, options, onChange }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: `grid gap-1 rounded-lg bg-bg p-1 ${options.length === 2 ? "grid-cols-2" : "grid-cols-3"}`,
		children: options.map(([id, label]) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
			type: "button",
			onClick: () => onChange(id),
			className: value === id ? "rounded-md bg-surface-2 px-2 py-2 text-xs font-medium text-fg" : "rounded-md px-2 py-2 text-xs text-muted",
			children: label
		}, id))
	});
}
function Stat({ k, v }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-xl border border-line bg-surface px-3 py-3",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "text-[11px] tracking-wide text-muted uppercase",
			children: k
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "mt-1 font-mono text-lg text-fg",
			children: v
		})]
	});
}
function Home() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DeskApp, {});
}
export { Home as component };
