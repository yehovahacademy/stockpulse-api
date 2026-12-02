import jwt from "jsonwebtoken";
import env from "../config/env.js";
import ApiError from "../utils/ApiError.js";

// Requires "Authorization: Bearer <token>" and puts the user's id on req.user.
// Routes use req.user.id — never a userId sent by the client.
export const requireAuth = (req, res, next) => {
    const header = req.headers.authorization || "";
    const [scheme, token] = header.split(" ");

    if (scheme !== "Bearer" || !token) {
        throw new ApiError(401, "Please log in to continue");
    }

    try {
        const payload = jwt.verify(token, env.jwtSecret);
        req.user = { id: payload.userId };
        next();
    } catch {
        throw new ApiError(401, "Your session has expired, please log in again");
    }
};
