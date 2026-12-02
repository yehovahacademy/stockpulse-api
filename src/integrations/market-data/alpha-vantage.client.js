// Backup market-data provider: Alpha Vantage.
// market-data.client.js calls this only when Twelve Data can't answer (out of credits).
//
// Free key limits: 25 requests per DAY and 1 request per second, one symbol per request,
// and daily history is limited to the last 100 trading days ("compact").
// So: requests are queued 1.1 s apart, we count our daily use, and once Alpha Vantage
// says the key is exhausted we stop asking for a while.
import env from "../../config/env.js";

const BASE_URL = "https://www.alphavantage.co/query";
const TIMEOUT_MS = 10_000;
const SPACING_MS = 1_100;
const EXHAUSTED_PAUSE_MS = 60 * 60_000; // after a limit message, rest for an hour

let usedToday = 0;
let usageDay = new Date().toISOString().slice(0, 10);
let pausedUntil = 0;
let queue = Promise.resolve();
let lastCall = 0;

const toNum = (v) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(String(v).replace("%", ""));
    return Number.isFinite(n) ? n : null;
};

/** Requests we may still make today. */
export function alphaVantageLeft() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== usageDay) {
        usageDay = today;
        usedToday = 0;
    }
    if (!env.alphaVantage.apiKey || Date.now() < pausedUntil) return 0;
    return Math.max(env.alphaVantage.requestsPerDay - usedToday, 0);
}

/** One request, queued so calls are at least SPACING_MS apart. Resolves null when unavailable. */
function call(params) {
    const turn = queue.then(async () => {
        if (alphaVantageLeft() < 1) return null;
        const wait = lastCall + SPACING_MS - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        lastCall = Date.now();
        usedToday += 1;

        const url = new URL(BASE_URL);
        for (const [k, v] of Object.entries({ ...params, apikey: env.alphaVantage.apiKey })) url.searchParams.set(k, v);

        try {
            const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
            const body = await res.json();
            // Limits come back as HTTP 200 with an "Information"/"Note" message instead of data
            if (body.Information || body.Note) {
                console.warn(`[alpha-vantage] limit: ${(body.Information || body.Note).slice(0, 120)}`);
                pausedUntil = Date.now() + EXHAUSTED_PAUSE_MS;
                return null;
            }
            if (body["Error Message"]) return null; // unknown symbol
            return body;
        } catch (err) {
            console.warn(`[alpha-vantage] ${err.name === "TimeoutError" ? "timed out" : "unreachable"}`);
            return null;
        }
    });
    queue = turn.catch(() => {});
    return turn;
}

/** Latest quote in the same shape as the Twelve Data client returns, or null. */
export async function avQuote(symbol) {
    const body = await call({ function: "GLOBAL_QUOTE", symbol });
    const q = body?.["Global Quote"];
    if (!q || !q["05. price"]) return null;
    return {
        symbol,
        name: symbol, // GLOBAL_QUOTE has no company name; the frontend falls back to the stored one
        exchange: null,
        currency: "USD",
        price: toNum(q["05. price"]),
        change: toNum(q["09. change"]),
        changePercent: toNum(q["10. change percent"]),
        open: toNum(q["02. open"]),
        high: toNum(q["03. high"]),
        low: toNum(q["04. low"]),
        prevClose: toNum(q["08. previous close"]),
        volume: toNum(q["06. volume"]),
        isMarketOpen: null,
        updatedAt: q["07. latest trading day"] ?? null,
        source: "alphavantage"
    };
}

/** Last ~100 trading days of candles, oldest first, or null. */
export async function avDaily(symbol) {
    const body = await call({ function: "TIME_SERIES_DAILY", symbol, outputsize: "compact" });
    const series = body?.["Time Series (Daily)"];
    if (!series) return null;
    return Object.entries(series)
        .map(([date, v]) => ({
            date,
            open: toNum(v["1. open"]),
            high: toNum(v["2. high"]),
            low: toNum(v["3. low"]),
            close: toNum(v["4. close"]),
            volume: toNum(v["5. volume"])
        }))
        .filter((c) => c.close !== null)
        .sort((a, b) => (a.date < b.date ? -1 : 1));
}
