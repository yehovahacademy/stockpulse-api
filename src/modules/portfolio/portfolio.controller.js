import { getPortfolio, addToPortfolio, updatePortfolio, removeFromPortfolio } from "./portfolio.service.js";

// req.user.id comes from the JWT (requireAuth)

export const getPortfolioController = async (req, res) => {
    const holdings = await getPortfolio(req.user.id);
    res.status(200).json(holdings);
};

export const addPortfolioController = async (req, res) => {
    const { holding, created } = await addToPortfolio(req.user.id, req.body ?? {});
    // 201 for a new holding, 200 when an existing one was topped up
    res.status(created ? 201 : 200).json(holding);
};

export const updatePortfolioController = async (req, res) => {
    const holding = await updatePortfolio(req.user.id, req.params.symbol, req.body ?? {});
    res.status(200).json(holding);
};

export const removePortfolioController = async (req, res) => {
    const removed = await removeFromPortfolio(req.user.id, req.params.symbol);
    res.status(200).json({ message: `${removed.symbol} removed from portfolio`, ...removed });
};
