import express from "express";
import {
  getStocks,
  getStocksBySymbols,
  getHistoricalStockPrices,
  getStockInsights
} from "./stocks.controller.js";

const router = express.Router();

router.get("/", getStocks);
router.get("/symbols", getStocksBySymbols);
router.get("/historical", getHistoricalStockPrices);
router.get("/insights", getStockInsights); // ?symbol=AAPL → profile, analyst ratings, next earnings


export default router;