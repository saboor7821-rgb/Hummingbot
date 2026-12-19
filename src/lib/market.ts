export type Venue = "binance" | "bitget";
export type Side = "buy" | "sell";
export type Algo = "twap" | "vwap";
export type Aggression = "passive" | "neutral" | "aggressive";

export type Level = { price: number; size: number };

export type Book = { bids: Level[]; asks: Level[] };

export type Child = {
  id: number;
  dueMs: number;
  qty: number;
  venue: Venue;
  filled: number;
  avg: number;
  role: "maker" | "taker" | "mixed" | "—";
  status: "scheduled" | "done";
};

export type Fill = {
  t: number;
  venue: Venue;
  price: number;
  qty: number;
  childId: number;
  role: "maker" | "taker";
};

export type Parent = {
  venue: Venue | "both";
  side: Side;
  algo: Algo;
  total: number;
  durationMs: number;
  aggression: Aggression;
  limitBps: number;
  arrivalMid: number;
  naiveAvg: number;
  naiveBps: number;
  children: Child[];
  fills: Fill[];
};

export type Desk = {
  simMs: number;
  mids: Record<Venue, number>;
  books: Record<Venue, Book>;
  parent: Parent | null;
  status: "idle" | "live" | "done";
  tapeVol: number;
};

export type Ticket = {
  venue: Venue | "both";
  side: Side;
  algo: Algo;
  total: number;
  minutes: number;
  slices: number;
  aggression: Aggression;
  limitBps: number;
  maxClip: number;
};

const px = (n: number) => Math.round(n * 10) / 10;
const qty = (n: number) => Math.round(n * 1000) / 1000;

function depth(venue: Venue) {
  return venue === "binance" ? 1 : 0.68;
}

export function makeBook(mid: number, venue: Venue): Book {
  const spread = venue === "binance" ? 0.4 : 0.8;
  const d = depth(venue);
  const bids: Level[] = [];
  const asks: Level[] = [];
  let b = mid - spread / 2;
  let a = mid + spread / 2;
  for (let i = 0; i < 14; i++) {
    const wobble = 0.55 + Math.random() * 1.8;
    bids.push({
      price: px(b),
      size: qty((0.35 + Math.random() * 1.6) * d * (1 + i * 0.18) * wobble),
    });
    asks.push({
      price: px(a),
      size: qty((0.35 + Math.random() * 1.6) * d * (1 + i * 0.18) * (2.1 - wobble * 0.4)),
    });
    b -= 0.4 + Math.random() * 1.1;
    a += 0.4 + Math.random() * 1.1;
  }
  return { bids, asks };
}

function cloneBook(book: Book): Book {
  return {
    bids: book.bids.map((l) => ({ ...l })),
    asks: book.asks.map((l) => ({ ...l })),
  };
}

export function walk(
  book: Book,
  side: Side,
  size: number,
  limit: number | null,
): { avg: number; filled: number; book: Book } {
  const next = cloneBook(book);
  const levels = side === "buy" ? next.asks : next.bids;
  let left = size;
  let notion = 0;
  let filled = 0;
  for (const lvl of levels) {
    if (left <= 0.0005) break;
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
  next.asks = next.asks.filter((l) => l.size > 0.001);
  next.bids = next.bids.filter((l) => l.size > 0.001);
  return { avg: filled > 0 ? notion / filled : 0, filled: qty(filled), book: next };
}

function vwapWeights(n: number): number[] {
  const raw = Array.from({ length: n }, (_, i) => {
    const x = n === 1 ? 0.5 : i / (n - 1);
    const u = (x - 0.5) * 2;
    return 0.55 + 1.35 * u * u;
  });
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / s);
}

function explode(pieces: { qty: number; venue: Venue }[], maxClip: number) {
  const out: { qty: number; venue: Venue }[] = [];
  for (const p of pieces) {
    let left = p.qty;
    const cap = Math.max(0.01, maxClip);
    while (left > cap + 0.0005) {
      out.push({ qty: qty(cap), venue: p.venue });
      left -= cap;
    }
    if (left > 0.0005) out.push({ qty: qty(left), venue: p.venue });
  }
  return out;
}

export function createDesk(binanceMid: number, bitgetMid: number): Desk {
  const b = binanceMid > 1000 ? binanceMid : 97240;
  const g = bitgetMid > 1000 ? bitgetMid : b + (Math.random() - 0.5) * 2;
  return {
    simMs: 0,
    mids: { binance: px(b), bitget: px(g) },
    books: { binance: makeBook(b, "binance"), bitget: makeBook(g, "bitget") },
    parent: null,
    status: "idle",
    tapeVol: 0,
  };
}

export function arm(desk: Desk, ticket: Ticket): Desk {
  const venues: Venue[] =
    ticket.venue === "both" ? ["binance", "bitget"] : [ticket.venue];
  const arrival =
    venues.reduce((s, v) => s + desk.mids[v], 0) / venues.length;
  const n = Math.max(4, Math.min(48, Math.round(ticket.slices)));
  const weights = ticket.algo === "vwap" ? vwapWeights(n) : Array.from({ length: n }, () => 1 / n);
  const pieces: { qty: number; venue: Venue }[] = [];
  weights.forEach((w, i) => {
    const venue = venues[i % venues.length]!;
    pieces.push({ qty: qty(ticket.total * w), venue });
  });
  let exploded = explode(pieces, ticket.maxClip);
  if (ticket.venue === "both") {
    exploded = exploded.map((p, i) => ({
      ...p,
      venue: i % 2 === 0 ? "binance" : "bitget",
    }));
  }
  const durationMs = Math.max(1, ticket.minutes) * 60_000;
  const children: Child[] = exploded.map((p, i) => ({
    id: i + 1,
    dueMs: Math.round(((i + 0.15) / exploded.length) * durationMs),
    qty: p.qty,
    venue: p.venue,
    filled: 0,
    avg: 0,
    role: "—",
    status: "scheduled",
  }));

  const primary = ticket.venue === "bitget" ? "bitget" : "binance";
  const bookForNaive =
    ticket.venue === "both"
      ? mergeBooks(desk.books.binance, desk.books.bitget)
      : desk.books[primary];
  const limit =
    ticket.side === "buy"
      ? arrival * (1 + ticket.limitBps / 10_000)
      : arrival * (1 - ticket.limitBps / 10_000);
  const naive = walk(bookForNaive, ticket.side, ticket.total, limit);
  const naiveAvg = naive.filled > 0 ? naive.avg : arrival;
  const naiveBps =
    ticket.side === "buy"
      ? ((naiveAvg - arrival) / arrival) * 10_000
      : ((arrival - naiveAvg) / arrival) * 10_000;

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
      fills: [],
    },
  };
}

function mergeBooks(a: Book, b: Book): Book {
  const bids = [...a.bids, ...b.bids].sort((x, y) => y.price - x.price);
  const asks = [...a.asks, ...b.asks].sort((x, y) => x.price - y.price);
  return { bids, asks };
}

function drift(mid: number): number {
  const shock = (Math.random() - 0.5) * mid * 0.00008;
  return px(mid + shock);
}

function replenish(book: Book, mid: number, venue: Venue): Book {
  const next = cloneBook(book);
  const d = depth(venue);
  while (next.bids.length < 12) {
    const last = next.bids[next.bids.length - 1]?.price ?? mid - 1;
    next.bids.push({
      price: px(last - 0.5 - Math.random()),
      size: qty((0.4 + Math.random() * 1.5) * d),
    });
  }
  while (next.asks.length < 12) {
    const last = next.asks[next.asks.length - 1]?.price ?? mid + 1;
    next.asks.push({
      price: px(last + 0.5 + Math.random()),
      size: qty((0.4 + Math.random() * 1.5) * d),
    });
  }
  const touch = 0.05 + Math.random() * 0.25 * d;
  if (next.bids[0]) next.bids[0].size = qty(next.bids[0].size + touch);
  if (next.asks[0]) next.asks[0].size = qty(next.asks[0].size + touch * 0.9);
  next.bids[0]!.price = px(Math.min(next.bids[0]!.price, mid - 0.2));
  next.asks[0]!.price = px(Math.max(next.asks[0]!.price, mid + 0.2));
  return next;
}

function limitPx(parent: Parent): number {
  const bps = parent.limitBps;
  return parent.side === "buy"
    ? parent.arrivalMid * (1 + bps / 10_000)
    : parent.arrivalMid * (1 - bps / 10_000);
}

function workChild(desk: Desk, child: Child, parent: Parent): { desk: Desk; child: Child; fills: Fill[] } {
  const venue = child.venue;
  let book = desk.books[venue];
  const lim = limitPx(parent);
  const fills: Fill[] = [];
  let filled = 0;
  let notion = 0;
  let maker = 0;
  let taker = 0;

  const hit = (price: number, q: number, role: "maker" | "taker") => {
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
      role,
    });
  };

  if (parent.aggression === "aggressive") {
    const res = walk(book, parent.side, child.qty, lim);
    book = res.book;
    if (res.filled > 0) hit(res.avg, res.filled, "taker");
  } else if (parent.aggression === "neutral") {
    const half = child.qty * 0.55;
    const touch = parent.side === "buy" ? book.bids[0] : book.asks[0];
    if (touch) hit(touch.price, half, "maker");
    const res = walk(book, parent.side, child.qty - filled, lim);
    book = res.book;
    if (res.filled > 0) hit(res.avg, res.filled, "taker");
  } else {
    const touch = parent.side === "buy" ? book.bids[0] : book.asks[0];
    if (touch) {
      const ok =
        parent.side === "buy" ? touch.price <= lim + 1e-9 : touch.price >= lim - 1e-9;
      if (ok) hit(touch.price, child.qty * (0.72 + Math.random() * 0.28), "maker");
    }
  }

  const nextChild: Child = {
    ...child,
    filled: qty(filled),
    avg: filled > 0 ? notion / filled : 0,
    role: maker > 0 && taker > 0 ? "mixed" : taker > 0 ? "taker" : maker > 0 ? "maker" : "—",
    status: "done",
  };

  return {
    desk: { ...desk, books: { ...desk.books, [venue]: book } },
    child: nextChild,
    fills,
  };
}

export function tick(desk: Desk, dt: number): Desk {
  let mids = {
    binance: drift(desk.mids.binance),
    bitget: drift(desk.mids.bitget),
  };
  // keep venues loosely tied
  mids = {
    binance: mids.binance,
    bitget: px(mids.binance + (mids.bitget - mids.binance) * 0.35 + (Math.random() - 0.5) * 0.4),
  };
  let next: Desk = {
    ...desk,
    simMs: desk.simMs + dt,
    mids,
    books: {
      binance: replenish(desk.books.binance, mids.binance, "binance"),
      bitget: replenish(desk.books.bitget, mids.bitget, "bitget"),
    },
    tapeVol: desk.tapeVol + (0.15 + Math.random() * 0.9),
  };
  if (!next.parent || next.status !== "live") return next;

  const parent = next.parent;
  const children = parent.children.map((c) => ({ ...c }));
  const fills = [...parent.fills];
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    if (c.status === "done") continue;
    if (next.simMs + 1 < c.dueMs) continue;
    const worked = workChild(next, c, parent);
    next = worked.desk;
    children[i] = worked.child;
    fills.push(...worked.fills);
  }
  const allDone = children.every((c) => c.status === "done") || next.simMs >= parent.durationMs + 400;
  // sweep leftovers on the last tick if still scheduled past duration
  if (next.simMs >= parent.durationMs && children.some((c) => c.status !== "done")) {
    for (let i = 0; i < children.length; i++) {
      if (children[i]!.status === "done") continue;
      const forced: Parent = { ...parent, aggression: "aggressive" };
      const worked = workChild(next, children[i]!, forced);
      next = worked.desk;
      children[i] = worked.child;
      fills.push(...worked.fills);
    }
  }
  const done = children.every((c) => c.status === "done");
  return {
    ...next,
    status: done || allDone ? "done" : "live",
    parent: { ...parent, children, fills },
  };
}

export function stats(parent: Parent | null) {
  if (!parent) {
    return { filled: 0, avg: 0, bps: 0, saved: 0, maker: 0, maxClip: 0, participation: 0 };
  }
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
    if (c.qty > maxClip && c.status === "scheduled") {
      /* scheduled clip can be larger than a print */
    }
    if (c.qty > maxClip) maxClip = c.qty;
  }
  const avg = filled > 0 ? notion / filled : 0;
  const bps =
    filled === 0
      ? 0
      : parent.side === "buy"
        ? ((avg - parent.arrivalMid) / parent.arrivalMid) * 10_000
        : ((parent.arrivalMid - avg) / parent.arrivalMid) * 10_000;
  return {
    filled,
    avg,
    bps,
    saved: parent.naiveBps - bps,
    maker: filled > 0 ? maker / filled : 0,
    maxClip,
    participation: 0,
  };
}

export function fmtPx(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function fmtQty(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

export function fmtBps(n: number) {
  const sign = n > 0.05 ? "+" : n < -0.05 ? "−" : "";
  return `${sign}${Math.abs(n).toFixed(1)}`;
}
