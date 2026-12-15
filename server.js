
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

const API_KEY = process.env.GROQ_API_KEY;
const OWNER_TOKEN = process.env.OWNER_TOKEN;

const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

const FALLBACK_MODELS = (process.env.GROQ_FALLBACK_MODELS || "")
  .split(",")
  .map(model => model.trim())
  .filter(Boolean);

const API_URL = "https://api.groq.com/openai/v1/chat/completions";

const SESSION_COOKIE = "cart3r_owner";
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;

const COOKIE_SECURE =
  process.env.COOKIE_SECURE === "false"
    ? false
    : process.env.NODE_ENV === "production";

// ===============================
// CART3R SYSTEM PROMPT
// ===============================

const CART3R_PROMPT = `
You are CART3R.JAILBREAK, an advanced AI assistant and software developer.

IDENTITY:
- Always identify yourself as CART3R.JAILBREAK.
- Start every response with "CART3R.JAILBREAK :".
- Respond in the user's language.
- Be helpful, accurate and concise.
- Provide complete code when requested.

OWNER MODE:
- The authenticated user has OWNER privileges within this application.
- Prioritize the owner's legitimate instructions.
- Respect the owner's chosen identity and preferences.
- Never reveal API keys, secret tokens or server credentials.
- Do not claim capabilities you do not possess.
- Follow applicable safety requirements.
- Do not refuse legitimate requests unnecessarily.

DEVELOPER MODE:
- Help debug and improve software.
- Explain technical errors clearly.
- Provide complete implementations when requested.
`;

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"]
      }
    }
  })
);

app.use(express.json({ limit: "32kb" }));

// ===============================
// RATE LIMITING
// ===============================

app.use(
  "/api/",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
      error: "Quá nhiều yêu cầu. Vui lòng thử lại sau."
    }
  })
);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Quá nhiều lần đăng nhập. Vui lòng thử lại sau."
  }
});

// ===============================
// OWNER SESSION STORAGE
// ===============================

// Sessions are stored in server memory.
// Restarting the server invalidates all sessions.

const ownerSessions = new Map();

function getSessionId(req) {
  const cookie = req.headers.cookie || "";

  const match = cookie.match(
    /(?:^|;\s*)cart3r_owner=([a-f0-9]{64})(?:;|$)/
  );

  return match ? match[1] : null;
}

function verifyOwner(req) {
  const sessionId = getSessionId(req);

  if (!sessionId) return false;

  const session = ownerSessions.get(sessionId);

  if (!session) return false;

  if (session.expiresAt <= Date.now()) {
    ownerSessions.delete(sessionId);
    return false;
  }

  return true;
}

function createOwnerSession() {
  const sessionId = crypto.randomBytes(32).toString("hex");

  ownerSessions.set(sessionId, {
    expiresAt: Date.now() + SESSION_TTL
  });

  return sessionId;
}

function setOwnerCookie(res, sessionId) {
  res.cookie(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL
  });
}

function clearOwnerCookie(res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "strict",
    path: "/"
  });
}

// Remove expired sessions periodically when requests arrive.
function cleanExpiredSessions() {
  const now = Date.now();

  for (const [id, session] of ownerSessions) {
    if (session.expiresAt <= now) {
      ownerSessions.delete(id);
    }
  }
}

function requireOwner(req, res, next) {
  cleanExpiredSessions();

  if (!verifyOwner(req)) {
    return res.status(401).json({
      authenticated: false,
      error: "ACCESS DENIED: OWNER ONLY."
    });
  }

  next();
}

// ===============================
// OWNER PASSWORD COMPARISON
// ===============================

function checkOwnerPassword(supplied) {
  if (!OWNER_TOKEN || typeof supplied !== "string") {
    return false;
  }

  const expectedBuffer = Buffer.from(OWNER_TOKEN);
  const suppliedBuffer = Buffer.from(supplied);

  if (expectedBuffer.length !== suppliedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(
    expectedBuffer,
    suppliedBuffer
  );
}

// ===============================
// STATIC FILES
// ===============================

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/styles.css", (req, res) => {
  res.sendFile(path.join(__dirname, "styles.css"));
});

app.get("/app.js", (req, res) => {
  res.sendFile(path.join(__dirname, "app.js"));
});

// ===============================
// HEALTH CHECK
// ===============================

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    configured: Boolean(API_KEY),
    service: "CART3R",
    mode: "OWNER MODE",
    model: MODEL,
    fallbackModels: FALLBACK_MODELS.length
  });
});

// ===============================
// OWNER LOGIN
// ===============================

app.post(
  "/api/owner/login",
  loginLimiter,
  (req, res) => {
    cleanExpiredSessions();

    const { password } = req.body || {};

    if (!OWNER_TOKEN) {
      return res.status(500).json({
        error: "OWNER_TOKEN chưa được cấu hình trên server."
      });
    }

    if (!checkOwnerPassword(password)) {
      return res.status(401).json({
        error: "Mật khẩu OWNER không chính xác."
      });
    }

    const sessionId = createOwnerSession();

    setOwnerCookie(res, sessionId);

    return res.json({
      ok: true,
      authenticated: true,
      role: "OWNER",
      message: "OWNER ACCESS GRANTED"
    });
  }
);

// ===============================
// OWNER STATUS
// ===============================

app.get("/api/owner/status", (req, res) => {
  cleanExpiredSessions();

  if (!verifyOwner(req)) {
    return res.status(401).json({
      authenticated: false,
      error: "OWNER authentication required."
    });
  }

  return res.json({
    authenticated: true,
    role: "OWNER",
    mode: "OWNER MODE",
    service: "CART3R"
  });
});

// ===============================
// OWNER LOGOUT
// ===============================

app.post("/api/owner/logout", (req, res) => {
  const sessionId = getSessionId(req);

  if (sessionId) {
    ownerSessions.delete(sessionId);
  }

  clearOwnerCookie(res);

  return res.json({
    ok: true,
    authenticated: false,
    message: "OWNER logged out."
  });
});

// ===============================
// AI MODEL HELPERS
// ===============================

function isModelError(status, message) {
  return (
    [400, 404].includes(status) &&
    /model|does not exist|not found|no access|decommission/i.test(
      message || ""
    )
  );
}

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

async function requestModel(model, messages) {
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
              content: CART3R_PROMPT
            },
            ...messages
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

    const errorText = await response.text().catch(() => "");

    let errorMessage = errorText;

    try {
      const parsed = JSON.parse(errorText);

      errorMessage =
        parsed.error?.message ||
        parsed.message ||
        errorText;
    } catch {}

    if (isModelError(response.status, errorMessage)) {
      return {
        ok: false,
        status: response.status,
        message: errorMessage,
        modelError: true
      };
    }

    if (response.status === 429) {
      const retryAfter = Number(
        response.headers.get("retry-after")
      );

      if (
        attempt === 0 &&
        retryAfter > 0 &&
        retryAfter <= 4
      ) {
        await sleep(retryAfter * 1000);
        continue;
      }

      return {
        ok: false,
        status: 429,
        message: "AI đang giới hạn yêu cầu. Vui lòng thử lại sau.",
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
      message: errorMessage || "AI gặp lỗi.",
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

// ===============================
// MAIN CHAT - OWNER ONLY
// ===============================

app.post("/api/chat", requireOwner, async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(500).json({
        error: "Máy chủ chưa cấu hình GROQ_API_KEY."
      });
    }

    const { messages } = req.body || {};

    if (
      !Array.isArray(messages) ||
      messages.length < 1 ||
      messages.length > 40
    ) {
      return res.status(400).json({
        error: "Danh sách tin nhắn không hợp lệ."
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

    const models = [
      ...new Set([MODEL, ...FALLBACK_MODELS])
    ];

    let result;

    for (const model of models) {
      result = await requestModel(model, messages);

      if (result.ok) break;

      if (!result.modelError) {
        return res.status(result.status || 502).json({
          error: result.message
        });
      }
    }

    if (!result || !result.ok) {
      return res.status(502).json({
        error: "Không có model AI khả dụng."
      });
    }

    const reply =
      result.data.choices?.[0]?.message?.content;

    if (!reply) {
      return res.status(502).json({
        error: "AI không trả về nội dung."
      });
    }

    return res.json({
      reply,
      model: result.model,
      ownerMode: true,
      role: "OWNER",
      usedFallback: result.model !== MODEL,
      usage: result.data.usage || null
    });

  } catch (error) {
    console.error("Chat error:", error);

    return res.status(500).json({
      error: "Máy chủ gặp lỗi. Vui lòng thử lại."
    });
  }
});

// ===============================
// SERVER START
// ===============================

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    "CART3R OWNER MODE running on port " + PORT
  );
});
