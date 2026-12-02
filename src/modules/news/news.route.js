import express from "express";
import { getNews } from "./news.controller.js";

const router = express.Router();

router.get("/", getNews); // GET /api/news?symbol=AAPL&limit=12  (no symbol → market news)

export default router;
