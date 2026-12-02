import { getNewsService } from "./news.service.js";

// Errors thrown by the service go to the error middleware

//GET NEWS

export const getNews = async (req, res) => {
    const news = await getNewsService(req.query.symbol, req.query.limit);
    res.status(200).json(news);
};
