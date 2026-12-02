import ApiError from "../utils/ApiError.js";

// Unknown routes → 404
export const notFound = (req, res, next) => {
    next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

// One place that turns errors into responses.
// Express 5 forwards errors thrown in async controllers here automatically,
// so controllers and services just `throw` — no try/catch or res in services.
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
    // Bad JSON body
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Request body is not valid JSON" });
    }

    // Prisma: unique constraint (e.g. same stock added twice at the same moment)
    if (err.code === "P2002") {
        return res.status(409).json({ message: "This item already exists" });
    }

    if (err instanceof ApiError) {
        return res.status(err.statusCode).json({ message: err.message });
    }

    console.error(`[${req.method} ${req.originalUrl}]`, err);
    return res.status(500).json({ message: "Internal server error" });
};
