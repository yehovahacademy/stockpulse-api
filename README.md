# StockPulse API

Backend for **StockPulse**, a stock tracker with a watchlist, a portfolio with live P&L, and a dashboard.
Built with Express 5 and Prisma 7 on PostgreSQL. Market data comes from Twelve Data, Finnhub and Alpha Vantage.

Frontend: [yehovahacademy/StockPulse](https://github.com/yehovahacademy/StockPulse)

MCP server: [yehovahacademy/stock-pulse-mcp](https://github.com/yehovahacademy/stock-pulse-mcp) (lets AI assistants like Claude read your portfolio, watchlist and market data)

## Tech stack

- **Node.js** 22.18+ (developed on 24). The app imports Prisma's generated `.ts` client directly, which needs Node's built-in TypeScript support.
- **Express 5**: async errors go straight to the error middleware.
- **Prisma 7** with the `pg` driver adapter, on **PostgreSQL**.
- **JWT** auth (`jsonwebtoken`) and **bcrypt** password hashing.

## Getting started

```bash
git clone https://github.com/yehovahacademy/stockpulse-api.git
cd stockpulse-api
npm install

cp .env.example .env        # then fill in the values (see below)

npx prisma migrate deploy   # create the tables
npx prisma generate         # build the Prisma client into src/generated/prisma

npm run dev                 # http://localhost:5000
```

`src/generated/prisma` is gitignored, so run `npx prisma generate` after every fresh clone and after any schema change.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with nodemon, restarting on file changes. Nodemon doesn't watch `.env`; type `rs` to restart after editing it. |
| `npm start` | Start with plain Node. |

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string, e.g. `postgresql://postgres@localhost:5433/stockpulse?schema=public` |
| `JWT_SECRET` | ✅ | Long random string used to sign login tokens |
| `JWT_EXPIRES_IN` | | Token lifetime, default `3d` |
| `PORT` | | Default `5000` |
| `API_KEY` | ✅ for charts | [Twelve Data](https://twelvedata.com) key |
| `API_BASE_URL` | | Default `https://api.twelvedata.com` |
| `MARKET_DATA_CREDITS_PER_MINUTE` | | Twelve Data credits per minute, default `8` (free plan) |
| `MARKET_DATA_QUOTE_TTL_SECONDS` | | How long a price stays cached, default `300` |
| `FINNHUB_API_KEY` | recommended | [Finnhub](https://finnhub.io) key for live quotes, logos, news, analyst ratings and earnings. Leave empty to turn those off. |
| `FINNHUB_CALLS_PER_MINUTE` | | Default `55` (free plan allows 60) |
| `ALPHA_VANTAGE_API_KEY` | | [Alpha Vantage](https://www.alphavantage.co) key, used as a backup |
| `ALPHA_VANTAGE_REQUESTS_PER_DAY` | | Default `25` (free plan) |

The app refuses to start without `DATABASE_URL` and `JWT_SECRET`. Never commit `.env`; it's gitignored.

## API

All responses are JSON. Errors look like `{ "message": "..." }`.
Routes marked 🔒 need an `Authorization: Bearer <token>` header. The token comes from login/register.

### Auth

| Method | Route | Body / query | Returns |
|---|---|---|---|
| POST | `/api/auth/register` | `{ name, email, password }` | `{ token, user }` |
| POST | `/api/auth/login` | `{ email, password }` | `{ token, user }` |
| GET 🔒 | `/api/auth/me` | | the logged-in user |

### Stocks (public)

| Method | Route | Query | Returns |
|---|---|---|---|
| GET | `/api/stocks` | | Popular US stocks with prices. Prices fill in as rate limits allow. |
| GET | `/api/stocks/symbols` | `symbols=AAPL,MSFT` (max 50) | Quotes: `{ symbol, name, logo, exchange, price, change, changePercent, open, high, low, prevClose, ... }` |
| GET | `/api/stocks/historical` | `symbol=AAPL&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` | Daily candles, oldest first: `{ date, open, high, low, close, volume }` |
| GET | `/api/stocks/insights` | `symbol=AAPL` | `{ profile, recommendations, nextEarnings }` (Finnhub) |

### News (public)

| Method | Route | Query | Returns |
|---|---|---|---|
| GET | `/api/news` | `limit=12` | Market news |
| GET | `/api/news` | `symbol=AAPL&limit=12` | That company's news from the last 7 days |

Each item: `{ id, headline, summary, source, url, image, publishedAt, related }`.

### Watchlist 🔒

| Method | Route | Body | |
|---|---|---|---|
| GET | `/api/watchlist` | | Your watchlist |
| POST | `/api/watchlist` | `{ symbol }` | Add a stock |
| DELETE | `/api/watchlist/:symbol` | | Remove a stock |

### Portfolio 🔒

| Method | Route | Body | |
|---|---|---|---|
| GET | `/api/portfolio` | | Your holdings |
| POST | `/api/portfolio` | `{ symbol, quantity, averagePrice }` | Add a holding (adds to an existing one) |
| PATCH | `/api/portfolio/:symbol` | `{ quantity?, averagePrice? }` | Edit a holding |
| DELETE | `/api/portfolio/:symbol` | | Remove a holding |

Quantities are whole numbers. Prices are stored as `Decimal(14,4)` and returned as strings, so no precision is lost.

### Dashboard 🔒

`GET /api/dashboard` returns everything the dashboard shows in one call, priced on the server:

```jsonc
{
  "summary": {
    "invested": 200, "currentValue": 927.4, "pnl": 727.4, "pnlPct": 363.7,
    "dayChange": 71.84, "dayChangePct": 8.4,
    "holdingsCount": 1, "watchlistCount": 2,
    "missingPrices": []          // symbols we couldn't price right now
  },
  "holdings":   [ /* each with price, value, pnl, pnlPct, dayChange, weight, logo */ ],
  "allocation": [ { "symbol": "AMD", "value": 927.4, "weight": 100 } ],
  "watchlist":  [ /* each with live price and changePercent */ ],
  "movers":     { "topGainer": { /* ... */ }, "topLoser": { /* ... */ } },
  "pricesError": null,           // set (instead of failing) when no provider can price anything
  "generatedAt": "2026-12-02T05:00:00.000Z"
}
```

Totals are added up with `Decimal` and rounded to 2 decimals at the end. `currentValue` and `pnl` are `null` while any holding is missing a price.

## Market data

Each provider's free plan has tight limits, so the server combines them:

| Data | Order tried |
|---|---|
| Live quotes | Finnhub → Twelve Data → last cached price → Alpha Vantage |
| Price history | Twelve Data → cache → Alpha Vantage (last ~100 trading days) |
| Logos, news, analyst ratings, earnings | Finnhub |

| Provider | Free plan | Notes |
|---|---|---|
| Finnhub | 60 calls/min | Quotes plus company profile (name, logo), cached for a week |
| Twelve Data | 8 credits/min, 800/day | 1 credit per symbol. US stocks only; NSE/BSE need a paid plan |
| Alpha Vantage | 25 requests/day, 1/sec | Backup only |

How the server stays inside those limits:

- **Caching:** prices are cached for 5 minutes. One year of daily candles is cached per stock for 12 hours, and every chart range (1M–1Y) is cut from it, so it costs 1 credit.
- **Waiting instead of failing:** the server counts its own usage per provider. When it runs out, a request waits up to ~12 s for credits instead of failing straight away.
- **Shared requests:** identical requests running at the same time share one API call.
- **Background limits:** the `/api/stocks` browse list only uses spare credits, so it never uses up what your portfolio prices need.
- **Unknown symbols:** symbols a provider can't price are remembered for an hour, so they don't use up credits.

All caches live in memory, so restarting the server clears them.

## Database

PostgreSQL, managed with Prisma migrations (`prisma/migrations`).

| Model | Holds |
|---|---|
| `User` | name, email (unique), password hash |
| `Stock` | symbol (unique), name, exchange. Created the first time anyone watches or buys it. |
| `Watchlist` | user ↔ stock (unique per pair) |
| `Portfolio` | user ↔ stock, quantity, average buy price |

Deleting a user deletes their watchlist and portfolio rows.

## Project structure

```
src/
  server.js                 starts the HTTP server
  app.js                    middleware + route mounting
  config/                   env loading/validation, Prisma client
  middleware/               requireAuth (JWT), error handler
  integrations/market-data/
    market-data.client.js   provider chain, caching, rate limiting
    finnhub.client.js
    alpha-vantage.client.js
  modules/<feature>/        route → controller → service
    auth/ stocks/ watchlist/ portfolio/ dashboard/ news/
  utils/                    ApiError
prisma/
  schema.prisma
  migrations/
```

Each feature module follows **route → controller → service**. Services throw `ApiError(status, message)`, and the error middleware turns that into the response.
