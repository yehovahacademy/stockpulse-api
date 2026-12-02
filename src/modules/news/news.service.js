import ApiError from "../../utils/ApiError.js";
import { finnhubEnabled, fhCompanyNews, fhMarketNews } from "../../integrations/market-data/finnhub.client.js";
import { normalizeSymbol } from "../stocks/stocks.service.js";

//GET NEWS — market news, or one company's news from the last week

export const getNewsService = async (symbol, limit) => {
    if (!finnhubEnabled()) {
        throw new ApiError(503, "News needs a Finnhub API key on the server (FINNHUB_API_KEY)");
    }
    const n = Math.min(Math.max(Number(limit) || 12, 1), 50);
    return symbol ? fhCompanyNews(normalizeSymbol(symbol), n) : fhMarketNews(n);
};
