import prisma from "../../config/db.js";
import { Prisma } from "../../generated/prisma/client.ts";
import { fetchQuotes } from "../../integrations/market-data/market-data.client.js";

const { Decimal } = Prisma;

// Money is summed with Decimal and only turned into a plain number (2 dp) at the end
const money = (d) => (d === null ? null : Number(d.toDecimalPlaces(2)));
const pct = (part, whole) => (part === null || whole === null || whole.isZero() ? null : Number(part.div(whole).mul(100).toDecimalPlaces(2)));
const dec = (n) => (n === null || n === undefined ? null : new Decimal(n));

/** Prices for these symbols, or an empty map + the reason when the providers can't answer. */
async function priceMap(symbols) {
    if (!symbols.length) return { quotes: {}, pricesError: null };
    try {
        const list = await fetchQuotes(symbols);
        return { quotes: Object.fromEntries(list.map((q) => [q.symbol, q])), pricesError: null };
    } catch (err) {
        return { quotes: {}, pricesError: err.message };
    }
}

//GET DASHBOARD — holdings valued at live prices, totals, allocation, watchlist and today's movers

export const getDashboardData = async (userId) => {
    const [holdingRows, watchRows] = await Promise.all([
        prisma.portfolio.findMany({ where: { userId }, include: { stock: true }, orderBy: { createdAt: "asc" } }),
        prisma.watchlist.findMany({ where: { userId }, include: { stock: true }, orderBy: { createdAt: "desc" } })
    ]);

    const symbols = [...new Set([...holdingRows, ...watchRows].map((r) => r.stock.symbol))];
    const { quotes, pricesError } = await priceMap(symbols);

    /* holdings */
    let invested = new Decimal(0);
    let value = new Decimal(0);
    let dayChange = new Decimal(0);
    const missingPrices = [];

    const holdings = holdingRows.map((row) => {
        const symbol = row.stock.symbol;
        const q = quotes[symbol];
        const cost = row.averageBuyPrice.mul(row.quantity);
        invested = invested.add(cost);

        const price = dec(q?.price);
        const worth = price ? price.mul(row.quantity) : null;
        const pnl = worth ? worth.sub(cost) : null;
        const today = q?.change !== null && q?.change !== undefined ? dec(q.change).mul(row.quantity) : null;
        if (worth) value = value.add(worth);
        else missingPrices.push(symbol);
        if (today) dayChange = dayChange.add(today);

        return {
            id: row.id,
            symbol,
            name: q?.name && q.name !== symbol ? q.name : row.stock.name,
            logo: q?.logo ?? null,
            quantity: row.quantity,
            averageBuyPrice: row.averageBuyPrice.toString(),
            invested: money(cost),
            price: money(price),
            value: money(worth),
            pnl: money(pnl),
            pnlPct: pct(pnl, cost),
            dayChange: money(today),
            dayChangePct: q?.changePercent ?? null,
            _worth: worth
        };
    });

    const allPriced = holdings.length > 0 && missingPrices.length === 0;
    const totalValue = allPriced ? value : null;
    const totalPnl = totalValue ? totalValue.sub(invested) : null;
    // Yesterday's value = today's value − today's change
    const dayBase = allPriced ? value.sub(dayChange) : null;

    // Weight in the portfolio: by current value when priced, otherwise by cost
    const weightBase = allPriced ? value : invested;
    for (const h of holdings) {
        const basis = allPriced ? h._worth : dec(h.invested);
        h.weight = weightBase.isZero() ? null : Number(basis.div(weightBase).mul(100).toDecimalPlaces(2));
        delete h._worth;
    }

    /* watchlist */
    const watchlist = watchRows.map((row) => {
        const q = quotes[row.stock.symbol];
        return {
            id: row.id,
            symbol: row.stock.symbol,
            name: q?.name && q.name !== row.stock.symbol ? q.name : row.stock.name,
            logo: q?.logo ?? null,
            exchange: q?.exchange ?? row.stock.exchange,
            price: q?.price ?? null,
            change: q?.change ?? null,
            changePercent: q?.changePercent ?? null,
            addedAt: row.createdAt
        };
    });

    /* today's best and worst across everything the user follows */
    const priced = symbols.map((s) => quotes[s]).filter((q) => q && q.changePercent !== null);
    const byMove = [...priced].sort((a, b) => b.changePercent - a.changePercent);
    const brief = (q) => (q ? { symbol: q.symbol, name: q.name, logo: q.logo ?? null, price: q.price, changePercent: q.changePercent } : null);

    return {
        summary: {
            invested: money(invested),
            currentValue: money(totalValue),
            pnl: money(totalPnl),
            pnlPct: pct(totalPnl, invested),
            dayChange: allPriced ? money(dayChange) : null,
            dayChangePct: allPriced ? pct(dayChange, dayBase) : null,
            holdingsCount: holdings.length,
            watchlistCount: watchlist.length,
            missingPrices
        },
        holdings,
        allocation: holdings
            .filter((h) => h.weight !== null)
            .map((h) => ({ symbol: h.symbol, value: h.value ?? h.invested, weight: h.weight }))
            .sort((a, b) => b.weight - a.weight),
        watchlist,
        movers: {
            topGainer: byMove[0] && byMove[0].changePercent > 0 ? brief(byMove[0]) : null,
            topLoser: byMove.at(-1) && byMove.at(-1).changePercent < 0 ? brief(byMove.at(-1)) : null
        },
        pricesError,
        generatedAt: new Date().toISOString()
    };
};
