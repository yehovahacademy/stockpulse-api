import express from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { getWatchListController, addToWatchListController, removeFromWatchListController } from "./watchlist.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/", getWatchListController);              // GET    /api/watchlist
router.post("/", addToWatchListController);           // POST   /api/watchlist        { symbol }
router.delete("/:symbol", removeFromWatchListController); // DELETE /api/watchlist/TCS

export default router;
