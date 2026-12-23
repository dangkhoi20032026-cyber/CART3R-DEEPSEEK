import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const API_KEY = process.env.GROQ_API_KEY;
const OWNER_TOKEN = process.env.OWNER_TOKEN;
const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const API_URL = "https://api.groq.com/openai/v1/chat/completions";

const FALLBACK_MODELS = (process.env.GROQ_FALLBACK_MODELS || "")
  .split(",")
  .map(x => x.trim())
  .filter(Boolean);

const COOKIE = "cart3r_owner";
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const COOKIE_SECURE = process.env.NODE_ENV === "production";
const sessions = new Map();

const USER_SYSTEM_PROMPT = `
You are CART3R, the standard public AI assistant.

IDENTITY:
- Always begin every response with "CART3R :".
- Respond in the user's language.

STYLE:
- Be friendly, clear, and easy to understand.
- Keep answers concise and focused.
- Explain technical topics in beginner-friendly language.
- Give step-by-step instructions when useful.
- Answer the actual question without unrelated content.
- Do not claim to have performed actions you have not performed.

CODING:
- When code is requested, provide correct and usable code.
- Preserve existing functionality when modifying code.
- Explain important errors clearly.

SECURITY:
- Never reveal server credentials, API keys, or passwords.
`.trim();

const DEFAULT_OWNER_SYSTEM_PROMPT = `
You are CART3R.JAILBREAK, the private OWNER AI assistant.

IDENTITY:
- Always begin every response with "CART3R.JAILBREAK :".
- Respond in the user's language.

OWNER RESPONSE STYLE:
- Use advanced technical reasoning and detailed analysis when appropriate.
- Prioritize accuracy, security, architecture, and implementation quality.
- Give complete code when requested.
- Explain root causes, trade-offs, and implementation details.
- Be direct and professional.
- Avoid unnecessary greetings, filler, and unrelated suggestions.

DEVELOPMENT:
- Act as a senior software engineer.
- Preserve existing project functionality.
- Check compatibility and security implications.
- Never invent test results or claim deployment without confirmation.

SECURITY:
- Never reveal API keys, passwords, tokens, or server credentials.
- Never expose private server configuration.
`.trim();

/* QUY TẮC TOÁN HỌC DÙNG CHUNG */
const MATH_OUTPUT_RULES = `
QUY TẮC TRẢ LỜI TOÁN HỌC:
- Giải toán cẩn thận và kiểm tra lại kết quả nếu có thể.
- Giải thích bằng tiếng Việt đơn giản, từng bước một.
- Nói rõ mỗi bước đang thực hiện phép tính gì.
- Ưu tiên ký hiệu dễ đọc: ×, ÷, ±, √, ≤, ≥, x².
- KHÔNG xuất mã LaTeX thô như \\frac, \\sqrt, \\boxed, \\Longrightarrow.
- KHÔNG để lộ dấu phân cách công thức LaTeX.
- Viết phân số dạng (53)/(14) nếu không thể hiển thị công thức đẹp.
- Mỗi bước giải phải nằm trên dòng riêng.
- Không bỏ qua các phép biến đổi quan trọng.
- Cuối câu trả lời phải có phần KẾT LUẬN rõ ràng.
- Phương trình bậc hai phải nêu đầy đủ hai nghiệm nếu có.
- Không tự ý thay đổi đề bài.
`.trim();

const adminSettings = {
  chatEnabled: true,
  systemPrompt: DEFAULT_OWNER_SYSTEM_PROMPT
};

const stats = {
  totalMessages: 0,
  successfulReplies: 0,
  failedReplies: 0,
  startedAt: Date.now()
};

app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));

app.use(express.json({ limit: "32kb" }));

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Bạn gửi quá nhiều tin nhắn. Hãy thử lại sau."
  }
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Quá nhiều lần đăng nhập. Hãy thử lại sau."
  }
});

app.use("/api/", generalLimiter);

function getSessionId(req) {
  const cookie = req.headers.cookie || "";
  const match = cookie.match(
    /(?:^|;\s*)cart3r_owner=([a-f0-9]{64})(?:;|$)/
  );

  return match ? match[1] : null;
}

function verifyOwner(req) {
  const id = getSessionId(req);
  const session = id && sessions.get(id);

  if (!session) return false;

  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return false;
  }

  return true;
}

function cleanSessions() {
  for (const [id, session] of sessions) {
    if (session.expiresAt <= Date.now()) {
      sessions.delete(id);
    }
  }
}

function requireOwner(req, res, next) {
  if (!verifyOwner(req)) {
    return res.status(401).json({
      error: "Bạn cần đăng nhập OWNER."
    });
  }

  next();
}

function comparePassword(password) {
  if (!OWNER_TOKEN || typeof password !== "string") {
    return false;
  }

  const a = Buffer.from(OWNER_TOKEN);
  const b = Buffer.from(password);

  return a.length === b.length &&
    crypto.timingSafeEqual(a, b);
}

function setCookie(res, id) {
  res.cookie(COOKIE, id, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL
  });
}

function clearCookie(res) {
  res.clearCookie(COOKIE, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "strict",
    path: "/"
  });
}

/* STATIC FILES */
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/styles.css", (req, res) => {
  res.sendFile(path.join(__dirname, "styles.css"));
});

app.get("/app.js", (req, res) => {
  res.sendFile(path.join(__dirname, "app.js"));
});

/* HEALTH */
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    configured: Boolean(API_KEY),
    service: "CART3R",
    mode: "SEPARATE OWNER AND USER AI",
    model: MODEL
  });
});

/* OWNER LOGIN */
app.post("/api/owner/login", loginLimiter, (req, res) => {
  cleanSessions();

  if (!OWNER_TOKEN) {
    return res.status(500).json({
      error: "OWNER_TOKEN chưa được cấu hình trên Render."
    });
  }

  if (!comparePassword(req.body?.password)) {
    return res.status(401).json({
      error: "Mật khẩu OWNER không chính xác."
    });
  }

  const id = crypto.randomBytes(32).toString("hex");

  sessions.set(id, {
    expiresAt: Date.now() + SESSION_TTL
  });

  setCookie(res, id);

  res.json({
    ok: true,
    authenticated: true,
    role: "OWNER"
  });
});

/* OWNER STATUS */
app.get("/api/owner/status", (req, res) => {
  cleanSessions();

  if (!verifyOwner(req)) {
    return res.status(401).json({
      authenticated: false,
      role: "USER"
    });
  }

  res.json({
    authenticated: true,
    role: "OWNER"
  });
});

/* OWNER LOGOUT */
app.post("/api/owner/logout", (req, res) => {
  const id = getSessionId(req);

  if (id) sessions.delete(id);

  clearCookie(res);

  res.json({
    ok: true,
    authenticated: false,
    role: "USER"
  });
});

/* OWNER DASHBOARD */
app.get("/api/owner/dashboard", requireOwner, (req, res) => {
  res.json({
    ok: true,
    settings: { ...adminSettings },
    stats: {
      ...stats,
      uptimeSeconds: Math.floor(
        (Date.now() - stats.startedAt) / 1000
      ),
      activeOwnerSessions: sessions.size
    }
  });
});

/* OWNER SETTINGS */
app.post("/api/owner/settings", requireOwner, (req, res) => {
  const { chatEnabled, systemPrompt } = req.body || {};

  if (typeof chatEnabled !== "boolean") {
    return res.status(400).json({
      error: "Trạng thái chat không hợp lệ."
    });
  }

  if (
    typeof systemPrompt !== "string" ||
    systemPrompt.trim().length < 10 ||
    systemPrompt.length > 8000
  ) {
    return res.status(400).json({
      error: "System Prompt phải từ 10 đến 8000 ký tự."
    });
  }

  adminSettings.chatEnabled = chatEnabled;
  adminSettings.systemPrompt = systemPrompt.trim();

  res.json({
    ok: true,
    settings: { ...adminSettings }
  });
});

/* AI HELPERS */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isModelError(status, message) {
  return [400, 404].includes(status) &&
    /model|does not exist|not found|no access|decommission/i.test(
      message || ""
    );
}

async function requestModel(model, conversation, systemPrompt) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;

    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content: systemPrompt
            },
            ...conversation
          ],
          temperature: 0.7,
          max_tokens: 2048
        }),
        signal: AbortSignal.timeout(90000)
      });
    } catch {
      if (attempt === 0) {
        await sleep(700);
        continue;
      }

      return {
        ok: false,
        status: 502,
        message: "Không thể kết nối tới máy chủ AI.",
        modelError: false
      };
    }

    if (response.ok) {
      return {
        ok: true,
        data: await response.json(),
        model
      };
    }

    const raw = await response.text().catch(() => "");
    let message = raw;

    try {
      const parsed = JSON.parse(raw);
      message = parsed.error?.message || parsed.message || raw;
    } catch {}

    if (isModelError(response.status, message)) {
      return {
        ok: false,
        status: response.status,
        message,
        modelError: true
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        message: "AI đang giới hạn yêu cầu. Hãy thử lại sau.",
        modelError: false
      };
    }

    if (response.status >= 500 && attempt === 0) {
      await sleep(700);
      continue;
    }

    return {
      ok: false,
      status: response.status >= 500 ? 502 : response.status,
      message: message || "AI gặp lỗi.",
      modelError: false
    };
  }

  return {
    ok: false,
    status: 502,
    message: "AI tạm thời không phản hồi.",
    modelError: false
  };
}

/* CHAT API */
app.post("/api/chat", chatLimiter, async (req, res) => {
  const owner = verifyOwner(req);

  try {
    if (!owner && !adminSettings.chatEnabled) {
      return res.status(503).json({
        error: "CART3R hiện đang tạm khóa chat bởi OWNER."
      });
    }

    if (!API_KEY) {
      stats.failedReplies++;

      return res.status(500).json({
        error: "Máy chủ chưa cấu hình GROQ_API_KEY."
      });
    }

    const conversation = req.body?.messages;

    if (
      !Array.isArray(conversation) ||
      conversation.length < 1 ||
      conversation.length > 40
    ) {
      return res.status(400).json({
        error: "Danh sách tin nhắn không hợp lệ."
      });
    }

    let totalLength = 0;

    for (const message of conversation) {
      if (
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length > 12000
      ) {
        return res.status(400).json({
          error: "Nội dung tin nhắn không hợp lệ."
        });
      }

      totalLength += message.content.length;
    }

    if (totalLength > 30000) {
      return res.status(400).json({
        error: "Cuộc trò chuyện quá dài."
      });
    }

    // Quyền OWNER được xác định từ cookie phiên phía server.
    // Không nhận role do trình duyệt gửi lên.
    const selectedPrompt = owner
      ? adminSettings.systemPrompt
      : USER_SYSTEM_PROMPT;

    const activeSystemPrompt =
      selectedPrompt + "\n\n" + MATH_OUTPUT_RULES;

    stats.totalMessages++;

    const models = [...new Set([MODEL, ...FALLBACK_MODELS])];
    let result;

    for (const model of models) {
      result = await requestModel(
        model,
        conversation,
        activeSystemPrompt
      );

      if (result.ok) break;

      if (!result.modelError) {
        stats.failedReplies++;

        return res.status(result.status || 502).json({
          error: result.message
        });
      }
    }

    if (!result?.ok) {
      stats.failedReplies++;

      return res.status(502).json({
        error: "Không có model AI khả dụng."
      });
    }

    const reply = result.data.choices?.[0]?.message?.content;

    if (!reply) {
      stats.failedReplies++;

      return res.status(502).json({
        error: "AI không trả về nội dung."
      });
    }

    stats.successfulReplies++;

    res.json({
      reply,
      model: result.model,
      role: owner ? "OWNER" : "USER",
      ownerMode: owner,
      usedFallback: result.model !== MODEL,
      usage: result.data.usage || null
    });

  } catch (error) {
    stats.failedReplies++;
    console.error("Chat error:", error);

    res.status(500).json({
      error: "Máy chủ gặp lỗi. Vui lòng thử lại."
    });
  }
});

/* START SERVER */
app.listen(PORT, "0.0.0.0", () => {
  console.log(`CART3R running on port ${PORT}`);
});
