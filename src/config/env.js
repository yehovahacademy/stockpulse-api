// Loads .env once and exposes typed settings.
// Imported first in server.js so every other module sees the values.
import "dotenv/config";

const required = ["DATABASE_URL", "JWT_SECRET"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Missing required env vars: ${missing.join(", ")} (check stockpulse-api/.env)`);
}

const env = {
  port: Number(process.env.PORT) || 5000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "3d",
  marketData: {
    // Twelve Data (https://twelvedata.com/docs)
    baseUrl: process.env.API_BASE_URL || "https://api.twelvedata.com",
    apiKey: process.env.API_KEY,
    // Free Basic plan = 8 API credits per minute (1 credit per symbol)
    creditsPerMinute: Number(process.env.MARKET_DATA_CREDITS_PER_MINUTE) || 8,
    // How long a price stays cached. Longer = fewer credits, slightly older prices.
    quoteTtlSeconds: Number(process.env.MARKET_DATA_QUOTE_TTL_SECONDS) || 300,
  },
  // Live quotes, logos, news, analyst ratings (https://finnhub.io/docs/api)
  finnhub: {
    apiKey: process.env.FINNHUB_API_KEY,
    // Free plan: 60 calls/minute. Keep a little headroom.
    callsPerMinute: Number(process.env.FINNHUB_CALLS_PER_MINUTE) || 55,
  },
  // Backup market data (https://www.alphavantage.co/documentation/)
  alphaVantage: {
    apiKey: process.env.ALPHA_VANTAGE_API_KEY,
    requestsPerDay: Number(process.env.ALPHA_VANTAGE_REQUESTS_PER_DAY) || 25,
  },
  // AI assistant (POST /api/chat). Optional: without a key the chat route answers 503.
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL,
  },
  // StockPulse MCP server (stockpulse-mcp, Streamable HTTP). Gives Gemini its tools.
  mcp: {
    serverUrl: process.env.MCP_SERVER_URL || "http://127.0.0.1:4000/mcp",
  },
};

export default env;
