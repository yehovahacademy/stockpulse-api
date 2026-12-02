// Finnhub: live quotes, company profiles (name + logo), news, analyst ratings, earnings.
// Free plan: 60 calls per minute, one symbol per call. Price history (candles) is a paid
// feature, so charts keep coming from Twelve Data.
//
// Everything here returns null / [] when Finnhub isn't configured or can't answer, so
// callers can fall back to the other providers without special cases.
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

const BASE_URL = "https://finnhub.io/api/v1";
const TIMEOUT_MS = 10_000;
const MAX_WAIT_MS = 8_000;
const PROFILE_TTL = 7 * 24 * 60 * 60_000; // names and logos hardly ever change
const NEWS_TTL = 10 * 60_000;
const INSIGHTS_TTL = 6 * 60 * 60_000;

export const finnhubEnabled = () => Boolean(env.finnhub.apiKey);

/* ───────────── cache + rate limit ───────────── */

const cache = new Map();
const cacheGet = (key) => {
    const hit = cache.get(key);
    return hit && hit.expires > Date.now() ? hit.value : undefined;
};
const cacheSet = (key, value, ttl) => cache.set(key, { value, expires: Date.now() + ttl });
const inflight = new Map();

/** Share one request between callers asking for the same thing at the same time, and cache it. */
function once(key, ttl, load) {
    const hit = cacheGet(key);
    if (hit !== undefined) return Promise.resolve(hit);
    if (inflight.has(key)) return inflight.get(key);
    const p = load()
        .then((value) => {
            if (value !== null) cacheSet(key, value, ttl);
            return value;
        })
        .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
}

let calls = []; // timestamps of calls in the last 60 s
let blockedUntil = 0; // set when Finnhub itself says 429

export function finnhubCallsLeft() {
    const cutoff = Date.now() - 60_000;
    calls = calls.filter((t) => t > cutoff);
    if (Date.now() < blockedUntil) return 0;
    return Math.max(env.finnhub.callsPerMinute - calls.length, 0);
}

let queue = Promise.resolve();
function reserve(maxWait = MAX_WAIT_MS) {
    const turn = queue.then(async () => {
        if (finnhubCallsLeft() > 0) {
            calls.push(Date.now());
            return true;
        }
        const wait = Math.max(calls[0] + 60_000, blockedUntil) - Date.now() + 50;
        if (wait > maxWait) return false;
        await new Promise((r) => setTimeout(r, wait));
        calls.push(Date.now());
        return true;
    });
    queue = turn.catch(() => {});
    return turn;
}

/** GET /api/v1{path}. Returns parsed JSON, or null when unavailable / no access. */
async function get(path, params = {}, { maxWait } = {}) {
    if (!finnhubEnabled()) return null;
    if (!(await reserve(maxWait))) return null;

    const url = new URL(BASE_URL + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);

    let res;
    try {
        // Token in a header, not the URL, so it never shows up in logs
        res = await fetch(url, { headers: { Accept: "application/json", "X-Finnhub-Token": env.finnhub.apiKey }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
        console.warn(`[finnhub] ${path} ${err.name === "TimeoutError" ? "timed out" : "unreachable"}`);
        return null;
    }
    if (res.status === 429) {
        blockedUntil = Date.now() + 60_000;
        console.warn("[finnhub] rate limit reached, pausing for a minute");
        return null;
    }
    if (res.status === 401) {
        console.error("[finnhub] API key rejected (check FINNHUB_API_KEY)");
        return null;
    }
    if (res.status === 403) return null; // endpoint not on the free plan
    if (!res.ok) {
        console.warn(`[finnhub] ${path} → ${res.status}`);
        return null;
    }
    return res.json().catch(() => null);
}

const ymd = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/* ───────────── profile (name + logo) ───────────── */

// Finnhub spells exchanges out in full ("NASDAQ NMS - GLOBAL MARKET", "NEW YORK STOCK EXCHANGE, INC.")
function shortExchange(name) {
    if (!name) return null;
    const n = name.toUpperCase();
    if (n.includes("NASDAQ")) return "NASDAQ";
    if (n.includes("NEW YORK STOCK EXCHANGE")) return "NYSE";
    if (n.includes("NYSE ARCA")) return "NYSE Arca";
    if (n.includes("NYSE AMERICAN") || n.includes("NYSE MKT")) return "NYSE American";
    return name;
}

/** { name, logo, exchange, industry, website, marketCap (USD), ipo, country, currency } or null */
export function fhProfile(symbol, opts) {
    return once(`profile:${symbol}`, PROFILE_TTL, async () => {
        const p = await get("/stock/profile2", { symbol }, opts);
        if (!p || !p.name) return null;
        return {
            name: p.name,
            logo: p.logo || null,
            exchange: shortExchange(p.exchange),
            industry: p.finnhubIndustry || null,
            website: p.weburl || null,
            // Finnhub reports market cap in millions
            marketCap: num(p.marketCapitalization) !== null ? p.marketCapitalization * 1e6 : null,
            ipo: p.ipo || null,
            country: p.country || null,
            currency: p.currency || "USD"
        };
    });
}

/* ───────────── quotes ───────────── */

/** Live quote in the shared quote shape (with name + logo from the profile), or null. */
export async function fhQuote(symbol, opts) {
    const q = await get("/quote", { symbol }, opts);
    // Unknown symbols come back as all zeros
    if (!q || !num(q.c) || (q.c === 0 && q.pc === 0)) return null;
    const profile = await fhProfile(symbol, opts).catch(() => null);
    return {
        symbol,
        name: profile?.name ?? symbol,
        logo: profile?.logo ?? null,
        exchange: profile?.exchange ?? null,
        currency: profile?.currency ?? "USD",
        price: num(q.c),
        change: num(q.d),
        changePercent: num(q.dp),
        open: num(q.o),
        high: num(q.h),
        low: num(q.l),
        prevClose: num(q.pc),
        volume: null, // not in Finnhub's quote
        isMarketOpen: null,
        updatedAt: q.t ? new Date(q.t * 1000).toISOString() : null,
        source: "finnhub"
    };
}

/* ───────────── news ───────────── */

const normalizeNews = (n) => ({
    id: n.id,
    headline: n.headline,
    summary: n.summary || "",
    source: n.source || "",
    url: n.url,
    image: n.image || null,
    publishedAt: n.datetime ? new Date(n.datetime * 1000).toISOString() : null,
    related: n.related ? String(n.related).split(",").filter(Boolean) : []
});

/** Latest general market news (newest first). */
export function fhMarketNews(limit = 20) {
    return once(`news:market`, NEWS_TTL, async () => {
        const list = await get("/news", { category: "general" });
        if (!Array.isArray(list)) return null;
        return list.filter((n) => n.headline && n.url).map(normalizeNews);
    }).then((list) => (list ?? []).slice(0, limit));
}

/** Company news from the last week (newest first). */
export function fhCompanyNews(symbol, limit = 20) {
    return once(`news:${symbol}`, NEWS_TTL, async () => {
        const list = await get("/company-news", { symbol, from: ymd(daysAgo(7)), to: ymd(new Date()) });
        if (!Array.isArray(list)) return null;
        return list
            .filter((n) => n.headline && n.url)
            .sort((a, b) => b.datetime - a.datetime)
            .map(normalizeNews);
    }).then((list) => (list ?? []).slice(0, limit));
}

/* ───────────── analyst ratings + earnings ───────────── */

/** Analyst recommendations, newest month first: [{ period, strongBuy, buy, hold, sell, strongSell }] */
export function fhRecommendations(symbol) {
    return once(`recs:${symbol}`, INSIGHTS_TTL, async () => {
        const list = await get("/stock/recommendation", { symbol });
        if (!Array.isArray(list)) return null;
        return list
            .map((r) => ({
                period: r.period,
                strongBuy: r.strongBuy ?? 0,
                buy: r.buy ?? 0,
                hold: r.hold ?? 0,
                sell: r.sell ?? 0,
                strongSell: r.strongSell ?? 0
            }))
            .sort((a, b) => (a.period < b.period ? 1 : -1));
    }).then((list) => list ?? []);
}

/** Next scheduled earnings within ~3 months: { date, hour, quarter, year, epsEstimate, revenueEstimate } or null */
export function fhNextEarnings(symbol) {
    return once(`earnings:${symbol}`, INSIGHTS_TTL, async () => {
        const today = ymd(new Date());
        const body = await get("/calendar/earnings", { symbol, from: today, to: ymd(new Date(Date.now() + 95 * 86_400_000)) });
        if (!body) return null;
        const next = (body.earningsCalendar ?? [])
            .filter((e) => e.date >= today)
            .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
        // Cache "none scheduled" too, as an empty object
        if (!next) return {};
        return {
            date: next.date,
            // bmo = before market open, amc = after market close, dmh = during market hours
            hour: next.hour || null,
            quarter: next.quarter ?? null,
            year: next.year ?? null,
            epsEstimate: num(next.epsEstimate),
            revenueEstimate: num(next.revenueEstimate)
        };
    }).then((e) => (e && e.date ? e : null));
}

/** Everything the stock page's insight cards need, in one call. */
export async function fhInsights(symbol) {
    if (!finnhubEnabled()) {
        throw new ApiError(503, "Company insights need a Finnhub API key on the server (FINNHUB_API_KEY)");
    }
    const [profile, recommendations, nextEarnings] = await Promise.all([
        fhProfile(symbol).catch(() => null),
        fhRecommendations(symbol).catch(() => []),
        fhNextEarnings(symbol).catch(() => null)
    ]);
    return { symbol, profile, recommendations: recommendations.slice(0, 4), nextEarnings };
}
