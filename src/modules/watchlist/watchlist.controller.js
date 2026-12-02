import { getWatchList, addToWatchList, removeFromWatchList } from "./watchlist.service.js";

// req.user.id comes from the JWT (requireAuth), so users can only see/change their own list

export const getWatchListController = async (req, res) => {
    const items = await getWatchList(req.user.id);
    res.status(200).json(items);
};

export const addToWatchListController = async (req, res) => {
    const { symbol, name } = req.body ?? {};
    const item = await addToWatchList(req.user.id, symbol, name);
    res.status(201).json(item);
};

export const removeFromWatchListController = async (req, res) => {
    const removed = await removeFromWatchList(req.user.id, req.params.symbol);
    res.status(200).json({ message: `${removed.symbol} removed from watchlist`, ...removed });
};
