import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

/**
 * Opens an MCP connection to the StockPulse MCP server *as this user*: their JWT is
 * forwarded in the Authorization header, and the MCP tools pass it on to this API.
 * So the assistant can only ever read the chatting user's own portfolio and watchlist.
 *
 * The MCP server is stateless, so we connect per chat request and close afterwards.
 */
export const connectMcpAsUser = async (token) => {
    const client = new Client({ name: "stockpulse-api", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(env.mcp.serverUrl), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });

    try {
        await client.connect(transport);
    } catch (error) {
        console.error(`[mcp] could not connect to ${env.mcp.serverUrl}:`, error.message);
        throw new ApiError(503, "The assistant's data service isn't reachable right now. Please try again shortly.");
    }

    return client;
};
