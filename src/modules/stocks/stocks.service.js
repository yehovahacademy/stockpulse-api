import prisma from "../../config/db.js";
import ApiError from "../../utils/ApiError.js";
import { fetchStockList, fetchQuotes, fetchHistory } from "../../integrations/market-data/market-data.client.js";
import { fhInsights } from "../../integrations/market-data/finnhub.client.js";

// US tickers: letters, digits, dot, dash (e.g. AAPL, BRK.B). & kept for older rows.
const SYMBOL_RE = /^[A-Z0-9.&-]{1,20}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const normalizeSymbol = (symbol) => {
    const clean = String(symbol ?? "").trim().toUpperCase();
    if (!SYMBOL_RE.test(clean)) {
        throw new ApiError(400, "Please provide a valid stock symbol, e.g. AAPL");
    }
    return clean;
};

/**
 * Get the Stock row for a symbol, creating it the first time someone uses it.
 * Watchlist and Portfolio rows point at Stock by id, so this runs before both.
 */
export const ensureStock = async (symbol, name) => {
    const clean = normalizeSymbol(symbol);
    return prisma.stock.upsert({
        where: { symbol: clean },
        update: {},
        create: { symbol: clean, name: name?.trim() || clean }
    });
};

//GET STOCKS

export const getStocksService = () => fetchStockList();

//GET STOCKS BY SYMBOLS

export const getStocksBySymbolsService = (symbols) => {
    const list = String(symbols ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

    if (!list.length) {
        throw new ApiError(400, "Query parameter 'symbols' is required, e.g. ?symbols=AAPL,MSFT");
    }
    if (list.length > 50) {
        throw new ApiError(400, "You can request at most 50 symbols at once");
    }

    return fetchQuotes([...new Set(list.map(normalizeSymbol))]);
};

//HISTORICAL STOCK PRICES

export const getHistoricalStockPricesService = (symbol, startDate, endDate) => {
    if (!DATE_RE.test(startDate ?? "") || !DATE_RE.test(endDate ?? "")) {
        throw new ApiError(400, "startDate and endDate are required in YYYY-MM-DD format");
    }
    if (startDate > endDate) {
        throw new ApiError(400, "startDate must be before endDate");
    }
    return fetchHistory(normalizeSymbol(symbol), startDate, endDate);
};

//COMPANY INSIGHTS — profile, analyst ratings, next earnings

export const getStockInsightsService = (symbol) => fhInsights(normalizeSymbol(symbol));
