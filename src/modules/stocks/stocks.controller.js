import { getStocksService, getStocksBySymbolsService, getHistoricalStockPricesService, getStockInsightsService } from "./stocks.service.js";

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
