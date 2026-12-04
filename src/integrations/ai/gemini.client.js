import { GoogleGenAI } from "@google/genai";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

// One shared Gemini client, created on first use so the API still starts without a key
let ai = null;

export const getGemini = () => {
    if (!env.gemini.apiKey || !env.gemini.model) {
        throw new ApiError(503, "The AI assistant isn't configured (set GEMINI_API_KEY and GEMINI_MODEL)");
    }
    ai ??= new GoogleGenAI({ apiKey: env.gemini.apiKey });
    return ai;
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Gemini answers 500/503 when it's briefly overloaded; worth a couple of retries.
// 429 (quota) is not retried: per-minute/per-day quotas don't clear in a few seconds,
// and every retry would use up more of the quota.
const RETRYABLE = new Set([500, 503]);

export const generateWithRetry = async (request, { maxAttempts = 3 } = {}) => {
    for (let attempt = 1; ; attempt++) {
        try {
            return await getGemini().models.generateContent(request);
        } catch (error) {
            if (!RETRYABLE.has(error.status) || attempt >= maxAttempts) throw error;

            const waitMs = 1000 * 2 ** (attempt - 1);
            console.warn(`[gemini] ${error.status} on attempt ${attempt}, retrying in ${waitMs / 1000}s`);
            await delay(waitMs);
        }
    }
};
