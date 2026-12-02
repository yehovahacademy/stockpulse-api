import prisma from "../../config/db.js";
import ApiError from "../../utils/ApiError.js";
import { ensureStock, normalizeSymbol } from "../stocks/stocks.service.js";

// Flatten { id, createdAt, stock: { symbol, name, exchange } } into what the client needs
const toItem = (row) => ({
    id: row.id,
    symbol: row.stock.symbol,
    name: row.stock.name,
    exchange: row.stock.exchange,
    createdAt: row.createdAt
});

//GET WATCHLIST

export const getWatchList = async (userId) => {
    const rows = await prisma.watchlist.findMany({
        where: { userId },
        include: { stock: true },
        orderBy: { createdAt: "desc" }
    });
    return rows.map(toItem);
};

//ADD TO WATCHLIST

export const addToWatchList = async (userId, symbol, name) => {
    const stock = await ensureStock(symbol, name);

    const existing = await prisma.watchlist.findUnique({
        where: { userId_stockId: { userId, stockId: stock.id } }
    });
    if (existing) {
        throw new ApiError(409, `${stock.symbol} is already in your watchlist`);
    }

    const row = await prisma.watchlist.create({
        data: { userId, stockId: stock.id },
        include: { stock: true }
    });
    return toItem(row);
};

//REMOVE FROM WATCHLIST

export const removeFromWatchList = async (userId, symbol) => {
    const clean = normalizeSymbol(symbol);

    // deleteMany scoped to this user: returns a count instead of throwing when nothing matches
    const { count } = await prisma.watchlist.deleteMany({
        where: { userId, stock: { symbol: clean } }
    });
    if (count === 0) {
        throw new ApiError(404, `${clean} is not in your watchlist`);
    }
    return { symbol: clean };
};
