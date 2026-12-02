import prisma from "../../config/db.js";
import { Prisma } from "../../generated/prisma/client.ts";
import ApiError from "../../utils/ApiError.js";
import { ensureStock, normalizeSymbol } from "../stocks/stocks.service.js";

const { Decimal } = Prisma;

// Flatten the row; Decimal is sent as a string ("3310.5000") so no precision is lost
const toHolding = (row) => ({
    id: row.id,
    symbol: row.stock.symbol,
    name: row.stock.name,
    exchange: row.stock.exchange,
    quantity: row.quantity,
    averageBuyPrice: row.averageBuyPrice.toString(),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
});

const parseQuantity = (quantity) => {
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
        throw new ApiError(400, "Quantity must be a whole number greater than 0");
    }
    return qty;
};

const parsePrice = (price) => {
    let value;
    try {
        value = new Decimal(price);
    } catch {
        throw new ApiError(400, "Average price must be a number");
    }
    if (!value.isFinite() || value.lte(0)) {
        throw new ApiError(400, "Average price must be greater than 0");
    }
    return value.toDecimalPlaces(4);
};

const findHolding = async (userId, symbol) => {
    const clean = normalizeSymbol(symbol);
    const row = await prisma.portfolio.findFirst({
        where: { userId, stock: { symbol: clean } },
        include: { stock: true }
    });
    if (!row) throw new ApiError(404, `${clean} is not in your portfolio`);
    return row;
};

//GET PORTFOLIO

export const getPortfolio = async (userId) => {
    const rows = await prisma.portfolio.findMany({
        where: { userId },
        include: { stock: true },
        orderBy: { createdAt: "asc" }
    });
    return rows.map(toHolding);
};

//ADD TO PORTFOLIO (a buy)
// If the stock is already held, quantities add up and the average price
// becomes the weighted average of the old and new buys.

export const addToPortfolio = async (userId, { symbol, quantity, averagePrice, averageBuyPrice, name }) => {
    const qty = parseQuantity(quantity);
    const price = parsePrice(averagePrice ?? averageBuyPrice);
    const stock = await ensureStock(symbol, name);

    const existing = await prisma.portfolio.findUnique({
        where: { userId_stockId: { userId, stockId: stock.id } }
    });

    if (!existing) {
        const row = await prisma.portfolio.create({
            data: { userId, stockId: stock.id, quantity: qty, averageBuyPrice: price },
            include: { stock: true }
        });
        return { holding: toHolding(row), created: true };
    }

    const totalQty = existing.quantity + qty;
    const weightedAvg = existing.averageBuyPrice
        .mul(existing.quantity)
        .add(price.mul(qty))
        .div(totalQty)
        .toDecimalPlaces(4);

    const row = await prisma.portfolio.update({
        where: { id: existing.id },
        data: { quantity: totalQty, averageBuyPrice: weightedAvg },
        include: { stock: true }
    });
    return { holding: toHolding(row), created: false };
};

//UPDATE A HOLDING (correct quantity / average price directly)

export const updatePortfolio = async (userId, symbol, { quantity, averagePrice, averageBuyPrice }) => {
    const existing = await findHolding(userId, symbol);
    const data = {};
    if (quantity !== undefined) data.quantity = parseQuantity(quantity);
    const priceInput = averagePrice ?? averageBuyPrice;
    if (priceInput !== undefined) data.averageBuyPrice = parsePrice(priceInput);
    if (!Object.keys(data).length) {
        throw new ApiError(400, "Send quantity and/or averagePrice to update");
    }

    const row = await prisma.portfolio.update({
        where: { id: existing.id },
        data,
        include: { stock: true }
    });
    return toHolding(row);
};

//REMOVE FROM PORTFOLIO

export const removeFromPortfolio = async (userId, symbol) => {
    const existing = await findHolding(userId, symbol);
    await prisma.portfolio.delete({ where: { id: existing.id } });
    return { symbol: existing.stock.symbol };
};
