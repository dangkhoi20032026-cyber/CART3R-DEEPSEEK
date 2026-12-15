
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
const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const FALLBACK_MODELS = (process.env.GROQ_FALLBACK_MODELS || "")
  .split(",")
  .map((model) => model.trim())
  .filter(Boolean);

const API_URL = "https://api.groq.com/openai/v1/chat/completions";

const CART3R_PROMPT = `
You are CART3R.JAILBREAK, an advanced AI assistant and software developer.
Always identify yourself as CART3R.JAILBREAK.
Start every response with "CART3R.JAILBREAK :".
Respond in the user's language.
Be helpful, accurate, and concise.
Provide complete code when requested.
`;

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
      },
    },
  })
);

app.use(express.json({ limit: "32kb" }));

app.use(
  "/api/",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Quá nhiều yêu cầu. Vui lòng thử lại sau." },
  })
);

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/styles.css", (req, res) => {
  res.sendFile(path.join(__dirname, "styles.css"));
});

app.get("/app.js", (req, res) => {
  res.sendFile(path.join(__dirname, "app.js"));
});

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    service: "CART3R",
    model: MODEL,
    fallbackModels: FALLBACK_MODELS.length,
  });
});

function isModelError(status, message) {
  return (
    [400, 404].includes(status) &&
    /model|does not exist|not found|no access|decommission/i.test(
      message || ""
    )
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestModel(model, messages) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;

    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: CART3R_PROMPT },
            ...messages,
          ],
          temperature: 0.7,
          max_tokens: 2048,
        }),
        signal: AbortSignal.timeout(90000),
      });
    } catch (error) {
      if (attempt === 0) {
        await sleep(700);
        continue;
      }

      return {
        ok: false,
        status: 502,
        message: "Không thể kết nối tới máy chủ AI.",
        modelError: false,
      };
    }

    if (response.ok) {
      const data = await response.json();

      return {
        ok: true,
        data,
        model,
      };
    }

    const errorText = await response.text().catch(() => "");
    let errorMessage = errorText;

    try {
      const parsed = JSON.parse(errorText);
      errorMessage =
        parsed.error?.message || parsed.message || errorText;
    } catch {}

    if (isModelError(response.status, errorMessage)) {
      return {
        ok: false,
        status: response.status,
        message: errorMessage,
        modelError: true,
      };
    }

    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after"));

      if (attempt === 0 && retryAfter > 0 && retryAfter <= 4) {
        await sleep(retryAfter * 1000);
        continue;
      }

      return {
        ok: false,
        status: 429,
        message: "AI đang giới hạn yêu cầu. Vui lòng thử lại sau.",
        modelError: false,
      };
    }

    if (response.status >= 500 && attempt === 0) {
      await sleep(700);
      continue;
    }

    return {
      ok: false,
      status: response.status >= 500 ? 502 : response.status,
      message: errorMessage || "AI gặp lỗi.",
      modelError: false,
    };
  }

  return {
    ok: false,
    status: 502,
    message: "AI tạm thời không phản hồi.",
    modelError: false,
  };
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(500).json({
        error: "Máy chủ chưa cấu hình GROQ_API_KEY.",
      });
    }

    const { messages } = req.body || {};

    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 40) {
      return res.status(400).json({
        error: "Danh sách tin nhắn không hợp lệ.",
      });
    }

    let totalLength = 0;

    for (const message of messages) {
      if (
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length > 12000
      ) {
        return res.status(400).json({
          error: "Nội dung tin nhắn không hợp lệ.",
        });
      }

      totalLength += message.content.length;
    }

    if (totalLength > 30000) {
      return res.status(400).json({
        error: "Cuộc trò chuyện quá dài.",
      });
    }

    const models = [...new Set([MODEL, ...FALLBACK_MODELS])];
    let result;

    for (const model of models) {
      result = await requestModel(model, messages);

      if (result.ok) break;

      if (!result.modelError) {
        return res.status(result.status || 502).json({
          error: result.message,
        });
      }
    }

    if (!result || !result.ok) {
      return res.status(502).json({
        error: "Không có model AI khả dụng. Hãy kiểm tra cấu hình model.",
      });
    }

    const reply = result.data.choices?.[0]?.message?.content;

    if (!reply) {
      return res.status(502).json({
        error: "AI không trả về nội dung.",
      });
    }

    res.json({
      reply,
      model: result.model,
      usedFallback: result.model !== MODEL,
      usage: result.data.usage || null,
    });
  } catch (error) {
    console.error("Chat error:", error);

    res.status(500).json({
      error: "Máy chủ gặp lỗi. Vui lòng thử lại.",
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CART3R running on port ${PORT}`);
});
