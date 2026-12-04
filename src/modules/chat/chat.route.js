import express from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { chatController } from "./chat.controller.js";

const router = express.Router();

router.use(requireAuth);

router.post("/", chatController); // POST /api/chat   { message, history: [{ role: "user" | "model", text }] } → { reply }

export default router;
