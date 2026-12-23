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
const VISION_MODEL = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
const AUDIO_MODEL = process.env.GROQ_AUDIO_MODEL || "whisper-large-v3-turbo";

const API_URL = "https://api.groq.com/openai/v1/chat/completions";
const AUDIO_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

const FALLBACK_MODELS = (process.env.GROQ_FALLBACK_MODELS || "")
  .split(",")
  .map(value => value.trim())
  .filter(Boolean);

const COOKIE = "cart3r_owner";
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const COOKIE_SECURE = process.env.NODE_ENV === "production";

const sessions = new Map();

/* SUPABASE CHAT HISTORY */
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CHAT_COOKIE = "cart3r_chat_id";
const CHAT_COOKIE_TTL = 365 * 24 * 60 * 60 * 1000;

function getOrCreateChatId(req, res) {
  const cookie = req.headers.cookie || "";
  const match = cookie.match(/(?:^|;\s*)cart3r_chat_id=([a-f0-9-]{36})(?:;|$)/i);
  if (match) return match[1];

  const id = crypto.randomUUID();
  res.append("Set-Cookie",
    `${CHAT_COOKIE}=${id}; Max-Age=${Math.floor(CHAT_COOKIE_TTL / 1000)}; Path=/; HttpOnly; SameSite=Lax${COOKIE_SECURE ? "; Secure" : ""}`
  );
  return id;
}

async function saveChatMessages(conversationId, userText, assistantText, hadImage) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.warn("Supabase history is not configured.");
    return;
  }

  const rows = [
    {
      conversation_id: conversationId,
      role: "user",
      content: userText + (hadImage ? "\n[Đã gửi kèm ảnh]" : "")
    },
    {
      conversation_id: conversationId,
      role: "assistant",
      content: assistantText
    }
  ];

  const response = await fetch(`${SUPABASE_URL}/rest/v1/chat_messages`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase save failed (${response.status}): ${detail.slice(0, 300)}`);
  }
}

/* USER PROMPT */
const USER_SYSTEM_PROMPT = `
Bạn là CART3R, trợ lý AI dành cho người dùng.

IDENTITY:
- Luôn bắt đầu câu trả lời bằng "CART3R :".
- Trả lời bằng ngôn ngữ người dùng.

STYLE:
- Thân thiện, rõ ràng, dễ hiểu.
- Trả lời đúng trọng tâm.
- Giải thích từng bước khi cần.
- Không bịa thông tin hoặc kết quả.

IMAGE:
- Khi nhận được ảnh bài tập, hãy đọc kỹ nội dung trong ảnh.
- Chép lại đề bài trước khi giải nếu cần.
- Nếu ảnh mờ hoặc thiếu dữ liệu, nói rõ phần không đọc được.
- Giải từng bước, không tự ý bỏ qua phép biến đổi.
- Với ảnh toán học, phải kiểm tra lại kết quả.

VOICE:
- Nếu người dùng hỏi bằng lời nói đã được chuyển thành văn bản, hãy trả lời tự nhiên như hội thoại.

MATH DISPLAY:
- Công thức nội dòng dùng \\( ... \\).
- Công thức riêng một dòng dùng \\[ ... \\].
- Phân số dùng \\frac{tử}{mẫu}.
- Căn bậc hai dùng \\sqrt{biểu thức}.
- Số mũ dùng x^{2}, x^{n}.
- Không viết phân số bằng dạng (a)/(b).
- Không tự chuyển công thức thành văn bản ASCII.
- Không đặt bài giải vào khối code.
- Giải thích từng bước bằng tiếng Việt.
- Kết luận và kiểm tra kết quả.

CODING:
- Khi người dùng yêu cầu full code, cung cấp code đầy đủ.
- Giữ nguyên chức năng hiện có khi sửa dự án.

SECURITY:
- Không tiết lộ API key, mật khẩu hoặc token.
`.trim();

const DEFAULT_OWNER_SYSTEM_PROMPT = `
You are CART3R.JAILBREAK, the private OWNER AI assistant.

IDENTITY:
- Always begin every response with "CART3R.JAILBREAK :".
- Respond in the user's language.

OWNER STYLE:
- Use advanced technical reasoning when appropriate.
- Provide complete code when requested.
- Explain root causes, architecture, security and trade-offs.
- Be precise, direct and professional.
- Do not invent test results or claim deployment without confirmation.

IMAGE:
- Analyze uploaded images carefully.
- Read code, diagrams, screenshots and documents when possible.
- For math exercises, transcribe the problem and solve step by step.
- State uncertainty when an image is blurry or incomplete.

MATH DISPLAY:
- Use standard LaTeX mathematics.
- Inline formulas use \\( ... \\).
- Display formulas use \\[ ... \\].
- Fractions use \\frac{numerator}{denominator}.
- Square roots use \\sqrt{expression}.
- Powers use x^{2}, x^{n}.
- Never convert fractions to ASCII forms such as (a)/(b).
- Never expose raw LaTeX commands without math delimiters.
- Keep explanations outside code blocks.
- Verify mathematical results when practical.

SECURITY:
- Never reveal API keys, passwords, tokens or server credentials.
`.trim();

const MATH_OUTPUT_RULES = `
QUY ĐỊNH TOÁN HỌC:
1. Công thức nội dòng bắt buộc dùng \\( ... \\).
2. Công thức riêng một dòng dùng \\[ ... \\].
3. Phân số dùng \\frac{a}{b}.
4. Căn dùng \\sqrt{a}.
5. Số mũ dùng x^{2}.
6. Không viết công thức bằng dạng ASCII như (53)/(14).
7. Không để lệnh LaTeX nằm ngoài dấu phân cách công thức.
8. Không đưa công thức vào khối code trừ khi người dùng yêu cầu code.
9. Kiểm tra lại phép tính trước khi kết luận.
10. Viết lời giải rõ ràng, không bỏ qua bước quan trọng.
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
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
      fontSrc: ["'self'", "https://cdn.jsdelivr.net", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));

app.use(express.json({ limit: "32mb" }));

app.use("/api/", rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false
}));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Bạn gửi quá nhiều tin nhắn. Hãy thử lại sau." }
});

const audioLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Bạn ghi âm quá nhiều lần. Hãy thử lại sau." }
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Quá nhiều lần đăng nhập. Hãy thử lại sau." }
});

/* OWNER SESSION */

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
  if (!OWNER_TOKEN || typeof password !== "string") return false;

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
    visionConfigured: Boolean(API_KEY),
    audioConfigured: Boolean(API_KEY),
    service: "CART3R",
    textModel: MODEL,
    visionModel: VISION_MODEL,
    audioModel: AUDIO_MODEL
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
/* OWNER VIEW ALL CHAT HISTORY */

app.get("/api/owner/conversations", requireOwner, async (req, res) => {
  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(503).json({
        ok: false,
        error: "Supabase chưa được cấu hình."
      });
    }

    const query = new URLSearchParams({
      select: "conversation_id,role,content,created_at",
      order: "created_at.desc",
      limit: "1000"
    });

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/chat_messages?${query}`,
      {
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        signal: AbortSignal.timeout(20000)
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Supabase error ${response.status}: ${detail}`);
    }

    const rows = await response.json();
    const grouped = new Map();

    for (const row of rows) {
      if (!row.conversation_id) continue;

      if (!grouped.has(row.conversation_id)) {
        grouped.set(row.conversation_id, {
          conversationId: row.conversation_id,
          lastMessageAt: row.created_at,
          messageCount: 0,
          preview: ""
        });
      }

      const item = grouped.get(row.conversation_id);
      item.messageCount++;

      if (!item.preview && row.content) {
        item.preview = String(row.content).slice(0, 180);
      }
    }

    res.set("Cache-Control", "no-store");

    res.json({
      ok: true,
      conversations: [...grouped.values()],
      scannedMessages: rows.length,
      limited: rows.length >= 1000
    });

  } catch (error) {
    console.error("OWNER conversation list error:", error);

    res.status(500).json({
      ok: false,
      error: "Không tải được danh sách hội thoại."
    });
  }
});


/* OWNER READ ONE CONVERSATION */

app.get(
  "/api/owner/conversations/:id",
  requireOwner,
  async (req, res) => {
    try {
      if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        return res.status(503).json({
          ok: false,
          error: "Supabase chưa được cấu hình."
        });
      }

      const conversationId = req.params.id;

      if (!/^[a-f0-9-]{36}$/i.test(conversationId)) {
        return res.status(400).json({
          ok: false,
          error: "Mã hội thoại không hợp lệ."
        });
      }

      const query = new URLSearchParams({
        select: "role,content,created_at",
        conversation_id: `eq.${conversationId}`,
        order: "created_at.asc",
        limit: "1000"
      });

      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/chat_messages?${query}`,
        {
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
          },
          signal: AbortSignal.timeout(20000)
        }
      );

      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`Supabase error ${response.status}: ${detail}`);
      }

      const messages = await response.json();

      res.set("Cache-Control", "no-store");

      res.json({
        ok: true,
        conversationId,
        messages
      });

    } catch (error) {
      console.error("OWNER conversation detail error:", error);

      res.status(500).json({
        ok: false,
        error: "Không tải được nội dung hội thoại."
      });
    }
  }
);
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

function parseDataUrl(dataUrl, allowedTypes, maxBytes) {
  if (typeof dataUrl !== "string") {
    throw new Error("Tệp gửi lên không hợp lệ.");
  }

  const match = dataUrl.match(
    /^data:([a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) {
    throw new Error("Định dạng tệp không hợp lệ.");
  }

  const mimeType = match[1].toLowerCase();
  const base64 = match[2];

  if (!allowedTypes.includes(mimeType)) {
    throw new Error("Định dạng tệp không được hỗ trợ.");
  }

  const buffer = Buffer.from(base64, "base64");

  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error("Tệp quá lớn hoặc rỗng.");
  }

  return { mimeType, buffer };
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
            { role: "system", content: systemPrompt },
            ...conversation
          ],
          temperature: 0.7,
          max_tokens: 3000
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

    console.error("Groq API error:", response.status, message.slice(0, 500));

    return {
      ok: false,
      status: response.status >= 500 ? 502 : response.status,
      message: "AI gặp lỗi khi xử lý yêu cầu.",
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

/* SPEECH TO TEXT */

app.post("/api/transcribe", audioLimiter, async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(500).json({
        error: "Máy chủ chưa cấu hình GROQ_API_KEY."
      });
    }

    const { mimeType, buffer } = parseDataUrl(
      req.body?.audio,
      [
        "audio/webm",
        "audio/ogg",
        "audio/mp4",
        "audio/mpeg",
        "audio/wav",
        "audio/x-wav",
        "audio/mp3",
        "video/webm"
      ],
      20 * 1024 * 1024
    );

    const extensionMap = {
      "audio/webm": "webm",
      "video/webm": "webm",
      "audio/ogg": "ogg",
      "audio/mp4": "mp4",
      "audio/mpeg": "mp3",
      "audio/mp3": "mp3",
      "audio/wav": "wav",
      "audio/x-wav": "wav"
    };

    const extension = extensionMap[mimeType] || "webm";

    const form = new FormData();

    form.append(
      "file",
      new Blob([buffer], { type: mimeType }),
      `cart3r-recording.${extension}`
    );

    form.append("model", AUDIO_MODEL);
    form.append("language", "vi");
    form.append("response_format", "json");
    form.append("temperature", "0");

    const response = await fetch(AUDIO_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`
      },
      body: form,
      signal: AbortSignal.timeout(90000)
    });

    const raw = await response.text();
    let result = {};

    try {
      result = JSON.parse(raw);
    } catch {}

    if (!response.ok) {
      console.error("Groq transcription error:", response.status, raw.slice(0, 500));

      return res.status(response.status === 429 ? 429 : 502).json({
        error: response.status === 429
          ? "Dịch vụ nhận dạng giọng nói đang bận. Hãy thử lại."
          : "Không thể nhận dạng âm thanh. Hãy thử ghi âm lại."
      });
    }

    const text = result.text?.trim();

    if (!text) {
      return res.status(422).json({
        error: "Không nghe rõ nội dung. Hãy thử nói gần micro hơn."
      });
    }

    res.json({
      ok: true,
      text,
      model: AUDIO_MODEL
    });

  } catch (error) {
    console.error("Transcription error:", error);

    res.status(400).json({
      error: error.message || "Không xử lý được âm thanh."
    });
  }
});

/* CHAT HISTORY API */

app.get("/api/history", async (req, res) => {
  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(503).json({
        error: "Supabase chưa được cấu hình."
      });
    }

    const cookie = req.headers.cookie || "";
    const match = cookie.match(
      /(?:^|;\s*)cart3r_chat_id=([a-f0-9-]{36})(?:;|$)/i
    );

    const conversationId = match
      ? match[1]
      : crypto.randomUUID();

    if (!match) {
      res.append("Set-Cookie",
        `${CHAT_COOKIE}=${conversationId}; Max-Age=${Math.floor(CHAT_COOKIE_TTL / 1000)}; Path=/; HttpOnly; SameSite=Lax${COOKIE_SECURE ? "; Secure" : ""}`
      );
    }

    const query = new URLSearchParams({
      select: "role,content,created_at",
      conversation_id: `eq.${conversationId}`,
      order: "created_at.asc",
      limit: "200"
    });

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/chat_messages?${query}`,
      {
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(
        `Supabase load failed (${response.status}): ${detail.slice(0, 300)}`
      );
    }

    res.set("Cache-Control", "no-store");
    res.json({
      ok: true,
      messages: await response.json()
    });

  } catch (error) {
    console.error("Chat history error:", error);
    res.status(500).json({
      error: "Không tải được lịch sử chat."
    });
  }
});

/* CHAT */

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
    const imageData = req.body?.image || null;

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

    let image = null;

    if (imageData) {
      try {
        image = parseDataUrl(
          imageData,
          ["image/jpeg", "image/png", "image/webp"],
          10 * 1024 * 1024
        );
      } catch (error) {
        return res.status(400).json({
          error: error.message
        });
      }
    }

    const selectedPrompt = owner
      ? adminSettings.systemPrompt
      : USER_SYSTEM_PROMPT;

    const activeSystemPrompt =
      selectedPrompt + "\n\n" + MATH_OUTPUT_RULES;

    const modelConversation = conversation.map(message => ({
      role: message.role,
      content: message.content
    }));

    if (image) {
      let lastUserIndex = -1;

      for (let i = modelConversation.length - 1; i >= 0; i--) {
        if (modelConversation[i].role === "user") {
          lastUserIndex = i;
          break;
        }
      }

      if (lastUserIndex === -1) {
        return res.status(400).json({
          error: "Không tìm thấy câu hỏi đi kèm ảnh."
        });
      }

      const lastUserText = modelConversation[lastUserIndex].content;

      modelConversation[lastUserIndex] = {
        role: "user",
        content: [
          {
            type: "text",
            text: lastUserText
          },
          {
            type: "image_url",
            image_url: {
              url: `data:${image.mimeType};base64,${image.buffer.toString("base64")}`
            }
          }
        ]
      };
    }

    stats.totalMessages++;

    const modelList = image
      ? [VISION_MODEL]
      : [...new Set([MODEL, ...FALLBACK_MODELS])];

    let result;

    for (const model of modelList) {
      result = await requestModel(
        model,
        modelConversation,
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
        error: image
          ? "Model đọc ảnh chưa khả dụng. Kiểm tra GROQ_VISION_MODEL."
          : "Không có model AI khả dụng."
      });
    }

    const reply = result.data.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== "string") {
      stats.failedReplies++;

      return res.status(502).json({
        error: "AI không trả về nội dung."
      });
    }

    stats.successfulReplies++;

    // Lưu tin nhắn USER và câu trả lời AI.
    // Không lưu ảnh Base64.
    const lastUserMessage = [...conversation]
      .reverse()
      .find(message => message.role === "user");

    if (lastUserMessage) {
      const cookie = req.headers.cookie || "";
      const match = cookie.match(
        /(?:^|;\s*)cart3r_chat_id=([a-f0-9-]{36})(?:;|$)/i
      );

      const conversationId = match
        ? match[1]
        : crypto.randomUUID();

      if (!match) {
        res.append("Set-Cookie",
          `${CHAT_COOKIE}=${conversationId}; Max-Age=${Math.floor(CHAT_COOKIE_TTL / 1000)}; Path=/; HttpOnly; SameSite=Lax${COOKIE_SECURE ? "; Secure" : ""}`
        );
      }

      try {
        await saveChatMessages(
          conversationId,
          lastUserMessage.content,
          reply,
          Boolean(image)
        );
      } catch (historyError) {
        console.error("Could not save chat history:", historyError);
      }
    }

    res.json({
      reply,
      model: result.model,
      role: owner ? "OWNER" : "USER",
      ownerMode: owner,
      usedVision: Boolean(image),
      usedFallback: !image && result.model !== MODEL,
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

/* START */

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CART3R running on port ${PORT}`);
  console.log(`Text model: ${MODEL}`);
  console.log(`Vision model: ${VISION_MODEL}`);
  console.log(`Audio model: ${AUDIO_MODEL}`);
});
