import { mcpToTool } from "@google/genai";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { generateWithRetry } from "../../integrations/ai/gemini.client.js";
import { connectMcpAsUser } from "../../integrations/ai/mcp.client.js";
import { buildSystemPrompt } from "./chat.prompt.js";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;
const MAX_HISTORY_TEXT = 4000;     // older replies are trimmed, not rejected
const MAX_TOOL_CALLS = 6;          // per question; each one is a full Gemini round trip
const TOOL_TIMEOUT_MS = 30_000;

// Small in-memory limit per user so one account can't burn through the Gemini quota.
// (Resets when the server restarts; fine for a single instance.)
const RATE_LIMIT = { max: 15, windowMs: 60_000 };
const recentRequests = new Map(); // userId -> timestamps
const inFlight = new Set();       // userIds with a question being answered

const checkRateLimit = (userId) => {
    const now = Date.now();
    const times = (recentRequests.get(userId) ?? []).filter((t) => now - t < RATE_LIMIT.windowMs);
    if (times.length >= RATE_LIMIT.max) {
        throw new ApiError(429, "You're sending messages too quickly. Please wait a moment and try again.");
    }
    times.push(now);
    recentRequests.set(userId, times);
};

// Validates the request body and converts it to Gemini's `contents` format
const toContents = (message, history) => {
    if (typeof message !== "string" || !message.trim()) {
        throw new ApiError(400, "Please enter a message");
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
        throw new ApiError(400, `Messages can be at most ${MAX_MESSAGE_LENGTH} characters`);
    }
    if (history !== undefined && !Array.isArray(history)) {
        throw new ApiError(400, "history must be an array");
    }

    const past = (history ?? [])
        .filter((h) => (h?.role === "user" || h?.role === "model") && typeof h.text === "string" && h.text.trim())
        .slice(-MAX_HISTORY_MESSAGES)
        .map((h) => ({ role: h.role, parts: [{ text: h.text.slice(0, MAX_HISTORY_TEXT) }] }));

    // Gemini expects the conversation to start with the user
    while (past.length && past[0].role !== "user") past.shift();

    return [...past, { role: "user", parts: [{ text: message.trim() }] }];
};

// Turns Gemini SDK errors into messages the user can act on
const toApiError = (error) => {
    if (error instanceof ApiError) return error;

    const status = error?.status;
    if (status === 429) {
        // Free-tier keys have a small daily request quota (each tool round trip counts as one)
        if (/PerDay/i.test(error.message)) {
            console.warn(`[chat] Gemini daily quota exhausted for ${env.gemini.model}`);
            return new ApiError(429, "The assistant has reached its daily usage limit. Please try again later.");
        }
        return new ApiError(429, "The assistant is busy right now. Please try again in a minute.");
    }
    if (status === 503 || status === 500) return new ApiError(503, "The AI service is temporarily unavailable. Please try again shortly.");
    if (status === 400 && /api key/i.test(error.message)) return new ApiError(503, "The AI assistant isn't configured correctly (invalid GEMINI_API_KEY).");
    if (status === 404) return new ApiError(503, `The configured Gemini model (${env.gemini.model}) isn't available.`);

    console.error("[chat] Gemini request failed:", error);
    return new ApiError(502, "The assistant ran into a problem answering that. Please try again.");
};

/**
 * Answers one chat message for one user.
 * Gemini gets the StockPulse MCP tools (connected with the user's own token) and calls them
 * itself through automatic function calling; we just return its final text.
 */
export const answerChat = async ({ userId, token, message, history }) => {
    const contents = toContents(message, history);

    if (inFlight.has(userId)) {
        throw new ApiError(429, "Please wait for the current answer before asking another question.");
    }
    checkRateLimit(userId);
    inFlight.add(userId);

    let mcp = null;
    try {
        mcp = await connectMcpAsUser(token);

        const response = await generateWithRetry({
            model: env.gemini.model,
            contents,
            config: {
                systemInstruction: buildSystemPrompt(),
                tools: [mcpToTool(mcp, { timeout: TOOL_TIMEOUT_MS })],
                automaticFunctionCalling: { maximumRemoteCalls: MAX_TOOL_CALLS },
                temperature: 0.4,
            },
        });

        const reply = response.text?.trim();
        if (!reply) {
            throw new ApiError(502, "The assistant couldn't put an answer together. Try asking in a different way.");
        }
        return { reply };

    } catch (error) {
        throw toApiError(error);

    } finally {
        inFlight.delete(userId);
        await mcp?.close().catch(() => {});
    }
};
