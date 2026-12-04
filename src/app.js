import express from "express";
import cors from "cors";

import stocksRoutes from "./modules/stocks/stocks.route.js";
import authRoutes from "./modules/auth/auth.route.js";
import watchlistRoutes from "./modules/watchlist/watchlist.route.js";
import portfolioRoutes from "./modules/portfolio/portfolio.route.js";
import newsRoutes from "./modules/news/news.route.js";
import dashboardRoutes from "./modules/dashboard/dashboard.route.js";
import chatRoutes from "./modules/chat/chat.route.js";
import { notFound, errorHandler } from "./middleware/error.middleware.js";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Stockpulse API is running successfully!"
    });
});

// Stock routes (public)
app.use("/api/stocks", stocksRoutes);

// News routes (public)
app.use("/api/news", newsRoutes);

// Login / register
app.use("/api/auth", authRoutes);

// Watchlist routes (login required)
app.use("/api/watchlist", watchlistRoutes);

// Portfolio routes (login required)
app.use("/api/portfolio", portfolioRoutes);

// Dashboard (login required)
app.use("/api/dashboard", dashboardRoutes);

// AI assistant (login required)
app.use("/api/chat", chatRoutes);

// Must come after all routes
app.use(notFound);
app.use(errorHandler);

export default app;
