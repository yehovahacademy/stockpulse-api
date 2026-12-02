import express from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { getDashboard } from "./dashboard.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/", getDashboard); // GET /api/dashboard → summary, holdings, allocation, watchlist, movers

export default router;
