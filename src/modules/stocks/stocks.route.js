import express from "express";
import {
  getStocks,
  getStocksBySymbols,
  getHistoricalStockPrices,
  getStockInsights,
  getStockLogo
} from "./stocks.controller.js";

const router = express.Router();

router.get("/", getStocks);
router.get("/symbols", getStocksBySymbols);
router.get("/historical", getHistoricalStockPrices);
router.get("/insights", getStockInsights); // ?symbol=AAPL → profile, analyst ratings, next earnings
router.get("/logo", getStockLogo);         // ?url=<finnhub logo url> → the image, browser-cacheable for 7 days


export default router;