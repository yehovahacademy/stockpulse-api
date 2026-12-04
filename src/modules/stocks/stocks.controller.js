import { getStocksService, getStocksBySymbolsService, getHistoricalStockPricesService, getStockInsightsService } from "./stocks.service.js";
import { getLogo } from "../../integrations/market-data/logo.proxy.js";

// Errors thrown by the service go to the error middleware

//GET STOCKS

export const getStocks = async (req, res) => {
    const stocks = await getStocksService();
    res.status(200).json(stocks);
};

//GET STOCKS BY SYMBOLS

export const getStocksBySymbols = async (req, res) => {
    const stocks = await getStocksBySymbolsService(req.query.symbols);
    res.status(200).json(stocks);
};

//HISTORICAL STOCK PRICES

export const getHistoricalStockPrices = async (req, res) => {
    const { symbol, startDate, endDate } = req.query;
    const prices = await getHistoricalStockPricesService(symbol, startDate, endDate);
    res.status(200).json(prices);
};

//COMPANY INSIGHTS

export const getStockInsights = async (req, res) => {
    const insights = await getStockInsightsService(req.query.symbol);
    res.status(200).json(insights);
};

//COMPANY LOGO — Finnhub's CDN forbids caching, so we serve each logo with a long cache lifetime

export const getStockLogo = async (req, res) => {
    const { body, type } = await getLogo(req.query.url);
    res.set({
        "Content-Type": type,
        "Cache-Control": "public, max-age=604800, stale-while-revalidate=86400", // 7 days
        // Logos are shown on the frontend's origin, not this API's
        "Cross-Origin-Resource-Policy": "cross-origin"
    });
    res.send(body);
};
