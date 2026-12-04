import { answerChat } from "./chat.service.js";

// requireAuth has already verified the token; we forward that same token to the MCP server
// so the assistant's tools act as this user (and only this user).
export const chatController = async (req, res) => {
    const token = req.headers.authorization.split(" ")[1];
    const { message, history } = req.body ?? {};

    const result = await answerChat({ userId: req.user.id, token, message, history });
    res.status(200).json(result);
};
