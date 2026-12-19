import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Layers, ShieldAlert } from "lucide-react";
import {
  arm,
  createDesk,
  fmtBps,
  fmtPx,
  fmtQty,
  stats,
  tick,
  type Aggression,
  type Algo,
  type Book,
  type Desk,
  type Side,
  type Ticket,
} from "@/lib/market";
import { getMarks } from "@/lib/marks.functions";

const SPEED = 40;

const emptyTicket = (): Ticket => ({
  venue: "both",
  side: "buy",
  algo: "twap",
  total: 18,
  minutes: 12,
  slices: 16,
  aggression: "neutral",
  limitBps: 12,
  maxClip: 0.45,
});

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function BookCol({
  name,
  book,
  mid,
  accent,
}: {
  name: string;
  book: Book;
  mid: number;
  accent: string;
}) {
  const asks = [...book.asks].slice(0, 8).reverse();
  const bids = book.bids.slice(0, 8);
  const max = Math.max(
    0.2,
    ...asks.map((l) => l.size),
    ...bids.map((l) => l.size),
  );
  const row = (price: number, size: number, tone: "bid" | "ask") => {
    const pct = Math.min(100, (size / max) * 100);
    return (
      <div key={`${tone}-${price}`} className="relative grid grid-cols-[1fr_auto] gap-2 px-2 py-1 font-mono text-xs">
        <span
          className="absolute inset-y-0 right-0 opacity-25"
          style={{
            width: `${pct}%`,
            background: tone === "bid" ? "var(--color-bid)" : "var(--color-ask)",
          }}
        />
        <span className={tone === "bid" ? "text-bid relative" : "text-ask relative"}>{fmtPx(price)}</span>
        <span className="text-fg relative">{fmtQty(size)}</span>
      </div>
    );
  };
  return (
    <section className="rounded-xl border border-line bg-surface">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <div>
          <p className="text-xs tracking-wide text-muted uppercase">{name}</p>
          <p className="font-mono text-sm text-fg">{fmtPx(mid)}</p>
        </div>
        <span className="rounded-full px-2 py-1 text-xs" style={{ background: accent, color: "var(--color-amber-ink)" }}>
          {name === "Binance" ? "deeper" : "wider"}
        </span>
      </header>
      <div className="grid grid-cols-[1fr_auto] px-2 pt-2 text-[10px] tracking-wide text-muted uppercase">
        <span>Price</span>
        <span>Size BTC</span>
      </div>
      <div>{asks.map((l) => row(l.price, l.size, "ask"))}</div>
      <div className="mx-2 my-1 border-t border-line" />
      <div>{bids.map((l) => row(l.price, l.size, "bid"))}</div>
    </section>
  );
}

export function DeskApp() {
  const [desk, setDesk] = useState<Desk>(() => createDesk(97240, 97241.2));
  const [ticket, setTicket] = useState<Ticket>(emptyTicket);
  const [markNote, setMarkNote] = useState("Synthetic book until a public mark arrives");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let cancel = false;
    getMarks()
      .then((m) => {
        if (cancel) return;
        if (m.binance > 1000) {
          setDesk((d) =>
            d.status === "idle"
              ? createDesk(m.binance, m.bitget > 1000 ? m.bitget : m.binance + 0.6)
              : d,
          );
          setMarkNote(
            m.bitget > 1000
              ? "Seeded from Binance and Bitget public last prices. Execution stays on the paper book."
              : "Seeded from the Binance public last. Bitget book is offset locally. No live orders.",
          );
        }
      })
      .catch(() => {
        if (!cancel) setMarkNote("Public marks unreachable. Using a synthetic BTC book.");
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setDesk((d) => {
        if (d.status !== "live") return d;
        const next = tick(d, 250 * SPEED);
        if (next.status === "done") setRunning(false);
        return next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [running]);

  const s = stats(desk.parent);
  const parent = desk.parent;
  const progress = parent ? Math.min(1, desk.simMs / parent.durationMs) : 0;

  const chart = useMemo(() => {
    if (!parent) return [];
    let cum = 0;
    return parent.fills.map((f, i) => {
      cum += f.qty;
      return {
        i: i + 1,
        cum: Math.round(cum * 1000) / 1000,
        price: Math.round(f.price * 10) / 10,
      };
    });
  }, [parent]);

  const set = <K extends keyof Ticket>(key: K, value: Ticket[K]) =>
    setTicket((t) => ({ ...t, [key]: value }));

  const start = () => {
    const total = Math.min(80, Math.max(0.5, ticket.total));
    const clip = Math.min(total, Math.max(0.05, ticket.maxClip));
    const next = arm(desk, { ...ticket, total, maxClip: clip });
    setDesk(next);
    setRunning(true);
  };

  const reset = () => {
    setRunning(false);
    setDesk((d) => createDesk(d.mids.binance, d.mids.bitget));
  };

  return (
    <main className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line px-4 py-4 md:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs tracking-[0.18em] text-amber uppercase">Paper execution</p>
            <h1 className="text-2xl font-semibold tracking-tight">SliceDesk</h1>
            <p className="max-w-xl text-sm text-muted">
              TWAP and VWAP parent orders broken into clips smaller than the touch, routed across Binance and Bitget style books.
            </p>
          </div>
          <p className="max-w-sm text-xs text-muted">{markNote}</p>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-4 md:px-6 lg:grid-cols-[280px_1fr]">
        <form
          className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!running) start();
          }}
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <Layers className="size-4 text-amber" />
            Parent order
          </div>

          <Field label="Venue">
            <Seg
              value={ticket.venue}
              options={[
                ["binance", "Binance"],
                ["bitget", "Bitget"],
                ["both", "Split"],
              ]}
              onChange={(v) => set("venue", v as Ticket["venue"])}
            />
          </Field>
          <Field label="Side">
            <Seg
              value={ticket.side}
              options={[
                ["buy", "Buy"],
                ["sell", "Sell"],
              ]}
              onChange={(v) => set("side", v as Side)}
            />
          </Field>
          <Field label="Schedule">
            <Seg
              value={ticket.algo}
              options={[
                ["twap", "TWAP"],
                ["vwap", "VWAP"],
              ]}
              onChange={(v) => set("algo", v as Algo)}
            />
          </Field>
          <Field label="Aggression">
            <Seg
              value={ticket.aggression}
              options={[
                ["passive", "Join"],
                ["neutral", "Mix"],
                ["aggressive", "Cross"],
              ]}
              onChange={(v) => set("aggression", v as Aggression)}
            />
          </Field>

          <label className="grid gap-1 text-xs text-muted">
            Size BTC
            <input
              className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
              type="number"
              min={0.5}
              max={80}
              step={0.5}
              value={ticket.total}
              onChange={(e) => set("total", Number(e.target.value))}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs text-muted">
              Minutes
              <input
                className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
                type="number"
                min={2}
                max={60}
                value={ticket.minutes}
                onChange={(e) => set("minutes", Number(e.target.value))}
              />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Slices
              <input
                className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
                type="number"
                min={4}
                max={40}
                value={ticket.slices}
                onChange={(e) => set("slices", Number(e.target.value))}
              />
            </label>
          </div>
          <label className="grid gap-1 text-xs text-muted">
            Max clip BTC
            <input
              className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
              type="number"
              min={0.05}
              max={10}
              step={0.05}
              value={ticket.maxClip}
              onChange={(e) => set("maxClip", Number(e.target.value))}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted">
            Limit vs arrival, bps
            <input
              className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
              type="number"
              min={2}
              max={80}
              value={ticket.limitBps}
              onChange={(e) => set("limitBps", Number(e.target.value))}
            />
          </label>

          <p className="text-xs leading-relaxed text-muted">
            {ticket.algo === "twap"
              ? "TWAP sends equal clips on a clock. A 18 BTC parent with a 0.45 clip never shows the full size."
              : "VWAP leans clips toward the open and close of the window, where crypto volume usually clusters."}
          </p>

          <button
            type="submit"
            disabled={running}
            className="mt-1 rounded-lg bg-amber px-3 py-3 text-sm font-semibold text-amber-ink disabled:opacity-50"
          >
            {running ? "Working the book" : "Arm parent"}
          </button>
          <button
            type="button"
            onClick={reset}
            className="rounded-lg border border-line px-3 py-2 text-sm text-muted"
          >
            Reset book
          </button>
        </form>

        <div className="flex flex-col gap-4">
          <section className="grid gap-3 sm:grid-cols-4">
            <Stat k="Filled" v={`${fmtQty(s.filled)} BTC`} />
            <Stat k="Avg vs arrival" v={`${fmtBps(s.bps)} bps`} />
            <Stat k="vs one-shot" v={`${fmtBps(s.saved)} bps`} />
            <Stat k="Maker share" v={`${Math.round(s.maker * 100)}%`} />
          </section>

          <section className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-muted">
              <span className="inline-flex items-center gap-1">
                <Activity className="size-3.5 text-amber" />
                {parent ? clock(desk.simMs) : "0:00"} / {parent ? clock(parent.durationMs) : clock(ticket.minutes * 60_000)}
              </span>
              <span>{parent ? parent.algo.toUpperCase() : "IDLE"} · {Math.round(progress * 100)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-bg">
              <div className="h-full bg-amber" style={{ width: `${progress * 100}%` }} />
            </div>
            <div className="mt-3 h-36">
              {chart.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart}>
                    <XAxis dataKey="i" hide />
                    <YAxis hide domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{
                        background: "#141b24",
                        border: "1px solid #2a3544",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                      formatter={(value, name) => [
                        name === "cum" ? `${value} BTC` : fmtPx(Number(value)),
                        name === "cum" ? "Filled" : "Print",
                      ]}
                    />
                    <Area dataKey="price" stroke="#e8b84a" fill="#e8b84a" fillOpacity={0.15} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <p className="flex h-full items-center text-sm text-muted">
                  Prints land here once the schedule starts. Playback is sped up so a multi-minute parent finishes in the preview.
                </p>
              )}
            </div>
          </section>

          <div className="grid gap-3 md:grid-cols-2">
            <BookCol name="Binance" book={desk.books.binance} mid={desk.mids.binance} accent="#e8b84a" />
            <BookCol name="Bitget" book={desk.books.bitget} mid={desk.mids.bitget} accent="#8b9aab" />
          </div>

          <section className="rounded-xl border border-line bg-surface">
            <header className="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted">
              <span>Child schedule</span>
              <span>
                Largest clip {fmtQty(s.maxClip || ticket.maxClip)} BTC
                {parent ? ` of ${fmtQty(parent.total)}` : ""}
              </span>
            </header>
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">When</th>
                    <th className="px-3 py-2 font-medium">Venue</th>
                    <th className="px-3 py-2 font-medium">Clip</th>
                    <th className="px-3 py-2 font-medium">Fill</th>
                    <th className="px-3 py-2 font-medium">Role</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {(parent?.children ?? []).slice(0, 24).map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="px-3 py-1.5">{c.id}</td>
                      <td className="px-3 py-1.5">{clock(c.dueMs)}</td>
                      <td className="px-3 py-1.5 capitalize">{c.venue}</td>
                      <td className="px-3 py-1.5">{fmtQty(c.qty)}</td>
                      <td className="px-3 py-1.5">
                        {c.status === "done" ? `${fmtQty(c.filled)} @ ${c.avg ? fmtPx(c.avg) : "—"}` : "queued"}
                      </td>
                      <td className="px-3 py-1.5">{c.role}</td>
                    </tr>
                  ))}
                  {!parent && (
                    <tr>
                      <td className="px-3 py-4 text-muted" colSpan={6}>
                        Arm a parent to build the hidden schedule.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {parent && (
            <p className="flex items-start gap-2 text-xs text-muted">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-amber" />
              One-shot market of {fmtQty(parent.total)} BTC would have paid about {fmtBps(parent.naiveBps)} bps
              through this book (avg {fmtPx(parent.naiveAvg)}). Slicing keeps each print near the touch.
              This desk does not send orders to Binance or Bitget.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted">{label}</span>
      {children}
    </div>
  );
}

function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className={`grid gap-1 rounded-lg bg-bg p-1 ${options.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={
            value === id
              ? "rounded-md bg-surface-2 px-2 py-2 text-xs font-medium text-fg"
              : "rounded-md px-2 py-2 text-xs text-muted"
          }
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-3">
      <p className="text-[11px] tracking-wide text-muted uppercase">{k}</p>
      <p className="mt-1 font-mono text-lg text-fg">{v}</p>
    </div>
  );
}
