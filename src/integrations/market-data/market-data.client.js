// The only file that talks to the market-data provider (Twelve Data).
// Everything else calls fetchStockList / fetchQuotes / fetchHistory and gets
// back our own clean shapes, so switching providers only touches this file.
//
// Providers, in order:
//   quotes:  Finnhub (60 calls/min, when FINNHUB_API_KEY is set) → Twelve Data → cache → Alpha Vantage
//   history: Twelve Data → cache → Alpha Vantage   (Finnhub candles are a paid feature)
//
// Twelve Data's free Basic plan allows 8 credits per minute and 800 per day,
// and every symbol in a request costs 1 credit. To live with that we:
//   - cache quotes (5 min by default) and one year of daily candles per stock (12 h);
//     every chart range (1M…1Y) is sliced from that one year, so it costs 1 credit total
//   - track our own credit use per minute; when it's spent, requests WAIT briefly for
//     credits to free up instead of failing straight away
//   - keep a reserve for the user's own stocks: the Stocks browse list only uses spare credits
//   - share in-flight requests, so two pages asking for AAPL at once cost 1 credit
//   - fall back to the last cached value when the budget is spent
//   - and when there's nothing cached either, ask the backup provider (Alpha Vantage,
//     25 requests/day) for a few of the missing stocks
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { alphaVantageLeft, avDaily, avQuote } from "./alpha-vantage.client.js";
import { finnhubCallsLeft, finnhubEnabled, fhQuote } from "./finnhub.client.js";

const TIMEOUT_MS = 10_000;
const QUOTE_TTL = env.marketData.quoteTtlSeconds * 1000;
const HISTORY_TTL = 12 * 60 * 60_000; // daily candles barely change: 12 hours
const HISTORY_DAYS = 400; // one fetch covers every range the app offers (up to 1Y)
const MAX_WAIT_MS = 12_000; // how long a request may wait for credits (frontend times out at 20 s)
const LIST_RESERVE = 4; // credits the browse list must leave for portfolio/watchlist prices
const AV_MAX_PER_REQUEST = 3; // backup calls are 1/second, so cap how long one request can take
const LIST_TTL = 5 * 60_000;
const NO_DATA_TTL = 60 * 60_000; // symbols the plan can't price (e.g. old NSE rows): don't retry for an hour

// Shown on GET /api/stocks. Free plan = US stocks only.
const POPULAR = [
    ["AAPL", "Apple Inc."],
    ["MSFT", "Microsoft Corporation"],
    ["NVDA", "NVIDIA Corporation"],
    ["GOOGL", "Alphabet Inc."],
    ["AMZN", "Amazon.com, Inc."],
    ["META", "Meta Platforms, Inc."],
    ["TSLA", "Tesla, Inc."],
    ["NFLX", "Netflix, Inc."],
    ["AMD", "Advanced Micro Devices, Inc."],
    ["JPM", "JPMorgan Chase & Co."],
    ["V", "Visa Inc."],
    ["DIS", "The Walt Disney Company"],
    ["KO", "The Coca-Cola Company"],
    ["NKE", "Nike, Inc."],
    ["INTC", "Intel Corporation"],
    ["SPOT", "Spotify Technology S.A."]
];

/* ───────────── small helpers ───────────── */

const cache = new Map(); // key → { value, expires }

const cacheGet = (key, { allowStale = false } = {}) => {
    const hit = cache.get(key);
    if (!hit) return undefined;
    if (hit.expires > Date.now() || allowStale) return hit.value;
    return undefined;
};
const cacheSet = (key, value, ttl) => cache.set(key, { value, expires: Date.now() + ttl });

// Credits spent in the last 60 s (one timestamp per credit)
let spent = [];
const creditsLeft = () => {
    const cutoff = Date.now() - 60_000;
    spent = spent.filter((t) => t > cutoff);
    return Math.max(env.marketData.creditsPerMinute - spent.length, 0);
};
const spend = (n) => {
    const now = Date.now();
    for (let i = 0; i < n; i++) spent.push(now);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ms until `n` credits are free (the oldest spends drop out of the 60 s window)
const msUntil = (n) => {
    creditsLeft();
    const mustExpire = spent.length - (env.marketData.creditsPerMinute - n);
    return mustExpire <= 0 ? 0 : spent[mustExpire - 1] + 60_000 - Date.now() + 50;
};

// Reservations go one at a time so two waiting requests can't both grab the same credits
let queue = Promise.resolve();
function reserve(n, maxWait = MAX_WAIT_MS) {
    const turn = queue.then(async () => {
        if (n > env.marketData.creditsPerMinute) return false;
        const wait = msUntil(n);
        if (wait > maxWait) return false;
        if (wait > 0) await sleep(wait);
        spend(n);
        return true;
    });
    queue = turn.catch(() => {});
    return turn;
}

const toNum = (v) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

const nextDay = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const rateLimited = () => new ApiError(503, "Market data rate limit reached (free plan: 8 stocks per minute). Try again in a minute.");

// Twelve Data sends errors as { status: "error", code, message }, often with HTTP 200
function toApiError(code, message = "", symbol) {
    console.error(`[market-data] ${code}: ${message.slice(0, 200)}`);
    if (code === 401) return new ApiError(502, "Market data provider rejected the API key");
    if (code === 429) return rateLimited();
    if (/plan/i.test(message)) {
        return new ApiError(404, `${symbol ?? "This symbol"} isn't covered by our market data plan (US stocks only, e.g. AAPL)`);
    }
    if (code === 400 || code === 404) {
        return new ApiError(404, `No market data found for ${symbol ?? "this symbol"}`);
    }
    return new ApiError(502, `Market data provider error (${code})`);
}

async function request(path, params, credits, { maxWait = MAX_WAIT_MS } = {}) {
    const { baseUrl, apiKey } = env.marketData;
    if (!apiKey) {
        throw new ApiError(503, "Market data isn't configured on the server (set API_KEY in .env)");
    }
    if (!(await reserve(credits, maxWait))) throw rateLimited();

    const url = new URL(baseUrl.replace(/\/+$/, "") + path);
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
    }

    let response;
    try {
        response = await fetch(url, {
            // Key goes in a header, not the URL, so it never shows up in logs
            headers: { Accept: "application/json", Authorization: `apikey ${apiKey}` },
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
    } catch (err) {
        const reason = err.name === "TimeoutError" ? "timed out" : "couldn't be reached";
        throw new ApiError(504, `Market data provider ${reason}`);
    }

    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.status === "error") {
        throw toApiError(body?.code ?? response.status, body?.message, params.symbol);
    }
    return body;
}

/* ───────────── normalizers: Twelve Data → our shapes ───────────── */

function normalizeQuote(raw) {
    return {
        symbol: raw.symbol,
        name: raw.name ?? raw.symbol,
        exchange: raw.exchange ?? null,
        currency: raw.currency ?? "USD",
        price: toNum(raw.close),
        change: toNum(raw.change),
        changePercent: toNum(raw.percent_change),
        open: toNum(raw.open),
        high: toNum(raw.high),
        low: toNum(raw.low),
        prevClose: toNum(raw.previous_close),
        volume: toNum(raw.volume),
        isMarketOpen: raw.is_market_open ?? null,
        updatedAt: raw.datetime ?? null
    };
}

const normalizeCandle = (v) => ({
    date: v.datetime,
    open: toNum(v.open),
    high: toNum(v.high),
    low: toNum(v.low),
    close: toNum(v.close),
    volume: toNum(v.volume)
});

/* ───────────── quotes ───────────── */

const inflight = new Map(); // symbol → Promise<quote | null>

/** One /quote call for several symbols (1 credit each). Resolves symbol → quote|null. */
function fetchQuoteBatch(symbols, opts) {
    const batch = request("/quote", { symbol: symbols.join(",") }, symbols.length, opts).then((body) => {
        // One symbol → the quote itself; several → { AAPL: {...}, MSFT: {...} }
        const bySymbol = symbols.length === 1 ? { [symbols[0]]: body } : body;
        const out = {};
        for (const s of symbols) {
            const raw = bySymbol[s];
            if (raw && raw.status !== "error" && raw.close !== undefined) {
                out[s] = normalizeQuote(raw);
                cacheSet(`quote:${s}`, out[s], QUOTE_TTL);
            } else {
                out[s] = null;
                cacheSet(`nodata:${s}`, true, NO_DATA_TTL);
                if (raw?.message) console.warn(`[market-data] ${s}: ${raw.message.slice(0, 120)}`);
            }
        }
        return out;
    }).catch((err) => {
        // A one-symbol request the plan can't serve comes back as a whole-request error
        if (err.statusCode === 404) for (const s of symbols) cacheSet(`nodata:${s}`, true, NO_DATA_TTL);
        throw err;
    });

    const promises = {};
    for (const s of symbols) {
        promises[s] = batch.then((out) => out[s]);
        inflight.set(s, promises[s]);
        promises[s].finally(() => inflight.delete(s)).catch(() => {});
    }
    return promises;
}

/**
 * Quotes for the given symbols. Fresh cache first, then one batch request for the missing
 * ones (waiting up to MAX_WAIT_MS for credits). `background` requests never wait and only
 * use credits above LIST_RESERVE. Anything still missing uses a stale cached quote if we
 * have one; symbols we can't price are left out of the result.
 */
export async function fetchQuotes(symbols, { quiet = false, background = false } = {}) {
    const result = {};
    const pending = {};
    let missing = [];

    for (const s of symbols) {
        const fresh = cacheGet(`quote:${s}`);
        if (fresh) result[s] = fresh;
        else if (cacheGet(`nodata:${s}`)) continue; // known unpriceable: don't spend a credit on it
        else if (inflight.has(s)) pending[s] = inflight.get(s);
        else missing.push(s);
    }

    // Finnhub first: 60 calls a minute goes much further than Twelve Data's 8.
    // A first-time quote also fetches the company profile (name + logo, cached for a week),
    // so the background browse list only uses Finnhub while plenty of calls are spare.
    if (finnhubEnabled() && missing.length) {
        const viaFinnhub = background ? missing.slice(0, Math.floor(Math.max(finnhubCallsLeft() - 20, 0) / 2)) : missing;
        const got = await Promise.all(
            viaFinnhub.map((s) => {
                const p = fhQuote(s, { maxWait: background ? 0 : undefined })
                    .then((q) => {
                        if (q) cacheSet(`quote:${s}`, q, QUOTE_TTL);
                        return q;
                    })
                    .catch(() => null);
                inflight.set(s, p);
                p.finally(() => inflight.delete(s));
                return p;
            })
        );
        viaFinnhub.forEach((s, i) => {
            if (got[i]) result[s] = got[i];
        });
        missing = missing.filter((s) => !result[s]);
    }

    // One request can never cost more than a minute's worth of credits
    const size = background
        ? Math.max(creditsLeft() - LIST_RESERVE, 0)
        : Math.min(missing.length, env.marketData.creditsPerMinute);
    const batch = missing.slice(0, size);
    let failure = null;
    if (batch.length) {
        Object.assign(pending, fetchQuoteBatch(batch, { maxWait: background ? 0 : MAX_WAIT_MS }));
    } else if (missing.length) {
        failure = rateLimited();
    }

    await Promise.all(
        Object.entries(pending).map(async ([s, p]) => {
            try {
                const q = await p;
                if (q) result[s] = q;
            } catch (err) {
                failure ??= err;
            }
        })
    );

    // Fill gaps with older quotes rather than showing nothing
    for (const s of symbols) {
        if (!result[s]) {
            const stale = cacheGet(`quote:${s}`, { allowStale: true });
            if (stale) result[s] = stale;
        }
    }

    // Still nothing for some stocks → backup provider (never for the background browse list)
    if (!background && alphaVantageLeft() > 0) {
        const gaps = symbols.filter((s) => !result[s] && !cacheGet(`nodata:${s}`)).slice(0, AV_MAX_PER_REQUEST);
        for (const s of gaps) {
            const q = await avQuote(s);
            if (q) {
                result[s] = q;
                cacheSet(`quote:${s}`, q, QUOTE_TTL);
            }
        }
    }

    const list = symbols.map((s) => result[s]).filter(Boolean);
    // Only fail the whole request when we have nothing at all to show
    if (!list.length && failure && !quiet) throw failure;
    if (!list.length && symbols.length === 1 && !quiet) {
        throw new ApiError(404, `No market data found for ${symbols[0]} (US stocks only, e.g. AAPL)`);
    }
    return list;
}

/* ───────────── list ───────────── */

/** Popular US stocks with whatever prices we can afford right now (rest come later). */
export async function fetchStockList() {
    const cached = cacheGet("list");
    if (cached) return cached;

    // Spare credits only: browsing must never starve the user's own portfolio prices
    const quotes = await fetchQuotes(POPULAR.map(([s]) => s), { quiet: true, background: true });
    const bySymbol = Object.fromEntries(quotes.map((q) => [q.symbol, q]));
    const list = POPULAR.map(([symbol, name]) => bySymbol[symbol] ?? { symbol, name, exchange: null, currency: "USD", price: null, change: null, changePercent: null });

    // Only cache the list once every stock has a price
    if (quotes.length === POPULAR.length) cacheSet("list", list, LIST_TTL);
    return list;
}

/* ───────────── history ───────────── */

const ymd = (d) => d.toISOString().slice(0, 10);

/** Raw daily candles for a date range (1 credit). */
function fetchRange(symbol, startDate, endDate) {
    return request("/time_series", {
        symbol,
        interval: "1day",
        start_date: startDate,
        end_date: nextDay(endDate), // Twelve Data's end_date is exclusive
        order: "ASC",
        outputsize: 5000
    }, 1).then((body) => (body.values ?? []).map(normalizeCandle).filter((c) => c.close !== null));
}

/** The last ~year of candles for a symbol, fetched once and shared by every chart range. */
function fetchYear(symbol) {
    const key = `year:${symbol}`;
    const fresh = cacheGet(key);
    if (fresh) return Promise.resolve(fresh);
    const known = cacheGet(`nodata-history:${symbol}`);
    if (known) return Promise.reject(known);
    if (inflight.has(key)) return inflight.get(key);

    const today = new Date();
    const from = new Date(today.getTime() - HISTORY_DAYS * 86_400_000);
    const promise = fetchRange(symbol, ymd(from), ymd(today))
        .then((candles) => {
            cacheSet(key, { from: ymd(from), candles }, HISTORY_TTL);
            return { from: ymd(from), candles };
        })
        .catch(async (err) => {
            // Out of credits → serve an older copy if we have one
            const stale = cacheGet(key, { allowStale: true });
            if (stale) return stale;
            if (err.statusCode === 404) {
                cacheSet(`nodata-history:${symbol}`, err, NO_DATA_TTL);
                throw err;
            }
            // …otherwise the backup provider's last ~100 trading days
            const candles = await avDaily(symbol);
            if (!candles?.length) throw err;
            const backup = { from: candles[0].date, candles, partial: true };
            cacheSet(key, backup, HISTORY_TTL);
            return backup;
        })
        .finally(() => inflight.delete(key));

    inflight.set(key, promise);
    return promise;
}

/** Daily candles between two YYYY-MM-DD dates, oldest first. */
export async function fetchHistory(symbol, startDate, endDate) {
    const year = await fetchYear(symbol);
    // Ranges older than our cached year (rare) get their own request. Backup data only
    // covers ~100 days, so longer ranges just show what we have rather than failing.
    if (startDate < year.from && !year.partial) return fetchRange(symbol, startDate, endDate);
    return year.candles.filter((c) => c.date >= startDate && c.date <= endDate);
}
