import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.GROQ_API_KEY;
const MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const API_URL = "https://api.groq.com/openai/v1/chat/completions";
app.use(helmet({
  // This app uses inline-free local CSS/JS. Keep CSP enabled.
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: "32kb" }));
app.use("/api/", rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a minute and try again." }
}));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, configured: Boolean(API_KEY), model: MODEL });
});

app.post("/api/chat", async (req, res) => {
  if (!API_KEY) {
    return res.status(503).json({
      error: "Server API key is not configured. Add DEEPSEEK_API_KEY to your .env file and restart the server."
    });
  }

  const messages = req.body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
    return res.status(400).json({ error: "messages must be an array containing 1–40 messages." });
  }

  const allowedRoles = new Set(["system", "user", "assistant"]);
  const safeMessages = [];
  let totalChars = 0;

  for (const item of messages) {
    if (!item || !allowedRoles.has(item.role) || typeof item.content !== "string") {
      return res.status(400).json({ error: "Each message needs a valid role and text content." });
    }
    if (item.content.length > 12000) {
      return res.status(400).json({ error: "A message is too long (maximum 12,000 characters)." });
    }
    totalChars += item.content.length;
    safeMessages.push({ role: item.role, content: item.content });
  }

  if (totalChars > 30000) {
    return res.status(400).json({ error: "Conversation is too large. Start a new chat." });
  }

  try {
    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        messages: safeMessages,
        stream: false
      }),
      signal: AbortSignal.timeout(90_000)
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("DeepSeek API error:", upstream.status, data?.error?.message || "Unknown error");
      return res.status(upstream.status >= 500 ? 502 : upstream.status).json({
        error: data?.error?.message || `DeepSeek API request failed (${upstream.status}).`
      });
    }

    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== "string") {
      return res.status(502).json({ error: "The AI provider returned an unexpected response." });
    }
    res.json({ reply, model: data.model || MODEL, usage: data.usage || null });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    console.error("Chat request failed:", error?.message || error);
    res.status(timedOut ? 504 : 502).json({
      error: timedOut ? "The AI request timed out. Please try again." : "Could not reach the AI provider."
    });
  }
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/styles.css", (_req, res) => {
  res.sendFile(path.join(__dirname, "styles.css"));
});

app.get("/app.js", (_req, res) => {
  res.sendFile(path.join(__dirname, "app.js"));
});
app.listen(PORT, "0.0.0.0", () => {
  console.log(`CART3R AI is running at http://localhost:${PORT}`);
  if (!API_KEY) console.warn("Missing DEEPSEEK_API_KEY. Add it to .env before chatting.");
});
