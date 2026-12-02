import express from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import {
    getPortfolioController,
    addPortfolioController,
    updatePortfolioController,
    removePortfolioController
} from "./portfolio.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/", getPortfolioController);                 // GET    /api/portfolio
router.post("/", addPortfolioController);                // POST   /api/portfolio      { symbol, quantity, averagePrice }
router.patch("/:symbol", updatePortfolioController);     // PATCH  /api/portfolio/TCS  { quantity?, averagePrice? }
router.delete("/:symbol", removePortfolioController);    // DELETE /api/portfolio/TCS

export default router;
