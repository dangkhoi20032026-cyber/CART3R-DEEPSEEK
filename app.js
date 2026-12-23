const $ = selector => document.querySelector(selector);

const chatForm = $("#chatForm");
const messageInput = $("#messageInput");
const chatMessages = $("#chatMessages");
const sendButton = $("#sendButton");
const welcome = $("#welcome");

const ownerModal = $("#ownerModal");
const ownerButton = $("#ownerButton");
const closeModal = $("#closeModal");
const ownerForm = $("#ownerForm");
const ownerPassword = $("#ownerPassword");
const ownerError = $("#ownerError");
const roleBadge = $("#roleBadge");

const ownerPanel = $("#ownerPanel");
const chatState = $("#chatState");
const messageCount = $("#messageCount");
const replyCount = $("#replyCount");
const uptimeValue = $("#uptimeValue");
const systemPromptInput = $("#systemPromptInput");
const saveSettingsButton = $("#saveSettingsButton");
const settingsMessage = $("#settingsMessage");

let ownerAuthenticated = false;
let messages = [];
let sending = false;
let dashboardTimer = null;
let librariesReady = null;
let libraryLoaders = new Map();

/* =====================================
   LOAD LIBRARIES
===================================== */

function loadScript(src) {
  if (libraryLoaders.has(src)) {
    return libraryLoaders.get(src);
  }

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");

    script.src = src;
    script.defer = true;

    script.onload = resolve;

    script.onerror = () => {
      libraryLoaders.delete(src);
      reject(new Error("Không tải được thư viện."));
    };

    document.head.appendChild(script);
  });

  libraryLoaders.set(src, promise);
  return promise;
}

async function loadLibraries() {
  if (librariesReady) return librariesReady;

  librariesReady = (async () => {
    const base = "https://cdn.jsdelivr.net/npm/";

    await loadScript(
      base + "marked@15.0.12/marked.min.js"
    );

    await loadScript(
      base + "dompurify@3.2.6/dist/purify.min.js"
    );

    if (!document.querySelector("#cart3r-katex-css")) {
      const css = document.createElement("link");

      css.id = "cart3r-katex-css";
      css.rel = "stylesheet";
      css.href =
        base + "katex@0.16.22/dist/katex.min.css";

      document.head.appendChild(css);
    }

    await loadScript(
      base + "katex@0.16.22/dist/katex.min.js"
    );

    await loadScript(
      base + "katex@0.16.22/dist/contrib/auto-render.min.js"
    );

    if (
      !window.marked ||
      !window.DOMPurify ||
      !window.katex ||
      !window.renderMathInElement
    ) {
      throw new Error("Thư viện CART3R chưa sẵn sàng.");
    }

    return true;
  })();

  try {
    return await librariesReady;
  } catch (error) {
    librariesReady = null;
    throw error;
  }
}

/* =====================================
   HTML ESCAPE
===================================== */

function escapeHTML(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* =====================================
   NORMALIZE MATHEMATICS
===================================== */

function normalizeMathSource(source) {
  let text = String(source ?? "");

  /*
   * Dạng:
   * \sqrt{53/14}
   *
   * Chuyển thành:
   * \sqrt{\frac{53}{14}}
   */

  text = text.replace(
    /\\sqrt\s*\{\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\}/g,
    (_, numerator, denominator) =>
      String.raw`\sqrt{\frac{${numerator}}{${denominator}}}`
  );

  /*
   * Dạng:
   * \sqrt{(53/14)}
   */

  text = text.replace(
    /\\sqrt\s*\{\s*\(\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\)\s*\}/g,
    (_, numerator, denominator) =>
      String.raw`\sqrt{\frac{${numerator}}{${denominator}}}`
  );

  /*
   * Dạng:
   * √(53/14)
   *
   * Nếu nằm trong công thức LaTeX thì chuyển
   * thành LaTeX chuẩn, không dùng dấu chia ASCII.
   */

  text = text.replace(
    /√\(\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\)/g,
    (_, numerator, denominator) =>
      String.raw`\sqrt{\frac{${numerator}}{${denominator}}}`
  );

  /*
   * Dạng Unicode có ±:
   * ±√(53/14)
   *
   * Tự tạo vùng công thức nếu đang là văn bản thường.
   */

  text = text.replace(
    /(?<!\\)\b(x\s*=\s*)?([±+\-]?)\s*√\(\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\)/g,
    (_, variable = "", sign = "", numerator, denominator) => {
      const prefix = variable ? "x=" : "";
      const mathSign = sign === "±"
        ? String.raw`\pm`
        : sign;

      return (
        String.raw`\(` +
        prefix +
        mathSign +
        String.raw`\sqrt{\frac{${numerator}}{${denominator}}}` +
        String.raw`\)`
      );
    }
  );

  return text;
}

/* =====================================
   PROTECT LATEX
===================================== */

function protectMath(source) {
  const formulas = [];

  source = normalizeMathSource(source);

  const pattern =
    /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$[^$\n]+\$/g;

  const protectedText = source.replace(
    pattern,
    formula => {
      const index = formulas.push(formula) - 1;

      return `CART3RMATHTOKEN${index}END`;
    }
  );

  return {
    text: protectedText,
    formulas
  };
}

/* =====================================
   RESTORE LATEX
===================================== */

function restoreMath(html, formulas) {
  return html.replace(
    /CART3RMATHTOKEN(\d+)END/g,
    (match, index) => {
      const formula = formulas[Number(index)];

      if (formula === undefined) {
        return match;
      }

      return escapeHTML(formula);
    }
  );
}

/* =====================================
   MARKDOWN + KATEX
===================================== */

async function renderAssistantMessage(element, content) {
  const source = normalizeMathSource(content);

  try {
    await loadLibraries();

    if (!element.isConnected) return;

    // Bảo vệ LaTeX trước khi Markdown xử lý.
    const protectedResult = protectMath(source);

    // Chuyển Markdown thành HTML.
    const markdownHTML = window.marked.parse(
      protectedResult.text,
      {
        gfm: true,
        breaks: true
      }
    );

    // Khôi phục công thức.
    const restoredHTML = restoreMath(
      markdownHTML,
      protectedResult.formulas
    );

    // Lọc HTML nguy hiểm.
    const safeHTML = window.DOMPurify.sanitize(
      restoredHTML,
      {
        USE_PROFILES: {
          html: true
        }
      }
    );

    element.innerHTML = safeHTML;

    // Render công thức toán.
    window.renderMathInElement(element, {
      delimiters: [
        {
          left: "$$",
          right: "$$",
          display: true
        },
        {
          left: "\\[",
          right: "\\]",
          display: true
        },
        {
          left: "\\(",
          right: "\\)",
          display: false
        },
        {
          left: "$",
          right: "$",
          display: false
        }
      ],

      throwOnError: false,
      strict: "ignore",
      trust: false,

      ignoredTags: [
        "script",
        "noscript",
        "style",
        "textarea",
        "pre",
        "code",
        "option"
      ]
    });

  } catch (error) {
    console.error("CART3R renderer:", error);

    // CDN lỗi thì vẫn giữ nội dung gốc.
    element.textContent = source;
  }
}

/* =====================================
   ROLE MANAGEMENT
===================================== */

function setOwnerStatus(authenticated) {
  ownerAuthenticated = authenticated;

  if (roleBadge) {
    roleBadge.textContent = authenticated
      ? "OWNER"
      : "USER";

    roleBadge.classList.toggle(
      "owner",
      authenticated
    );
  }

  if (ownerButton) {
    ownerButton.textContent = authenticated
      ? "OWNER LOGOUT"
      : "OWNER LOGIN";
  }

  ownerPanel?.classList.toggle(
    "hidden",
    !authenticated
  );

  document.body.classList.toggle(
    "owner-mode",
    authenticated
  );

  document.body.classList.toggle(
    "user-mode",
    !authenticated
  );

  const welcomeTitle = welcome?.querySelector("h1");
  const welcomeDescription = welcome?.querySelector("p");

  if (welcomeTitle) {
    welcomeTitle.textContent = authenticated
      ? "CART3R.JAILBREAK"
      : "CART3R AI";
  }

  if (welcomeDescription) {
    welcomeDescription.textContent = authenticated
      ? "OWNER MODE • ADVANCED AI SYSTEM"
      : "Your personal AI assistant";
  }

  if (authenticated) {
    loadDashboard();
  } else if (dashboardTimer) {
    clearInterval(dashboardTimer);
    dashboardTimer = null;
  }
}

/* =====================================
   ADD MESSAGE
===================================== */

function addMessage(role, content) {
  welcome?.classList.add("hidden");

  const element = document.createElement("div");

  element.className = `message ${role}`;

  if (role === "assistant") {
    element.textContent = String(content ?? "");
    renderAssistantMessage(element, content);
  } else {
    element.textContent = String(content ?? "");
  }

  chatMessages.appendChild(element);

  element.scrollIntoView({
    behavior: "smooth",
    block: "end"
  });

  return element;
}

/* =====================================
   CHECK OWNER
===================================== */

async function checkOwner() {
  try {
    const response = await fetch(
      "/api/owner/status",
      {
        credentials: "same-origin"
      }
    );

    setOwnerStatus(response.ok);

  } catch (error) {
    console.error(error);
    setOwnerStatus(false);
  }
}

/* =====================================
   SEND MESSAGE
===================================== */

async function sendMessage(text) {
  if (sending || !text.trim()) return;

  sending = true;

  sendButton.disabled = true;

  messages.push({
    role: "user",
    content: text.trim()
  });

  addMessage("user", text.trim());

  const loading = addMessage(
    "assistant",
    "CART3R đang suy nghĩ..."
  );

  try {
    const response = await fetch(
      "/api/chat",
      {
        method: "POST",
        credentials: "same-origin",

        headers: {
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          messages
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không thể gửi tin nhắn."
      );
    }

    messages.push({
      role: "assistant",
      content: data.reply
    });

    loading.classList.toggle(
      "owner-reply",
      data.role === "OWNER" && ownerAuthenticated
    );

    await renderAssistantMessage(
      loading,
      data.reply
    );

  } catch (error) {
    loading.textContent = "Lỗi: " + error.message;

    if (
      messages.length &&
      messages[messages.length - 1].role === "assistant"
    ) {
      messages.pop();
    }

  } finally {
    sending = false;
    sendButton.disabled = false;
    messageInput.focus();

    if (ownerAuthenticated) {
      loadDashboard();
    }
  }
}

/* =====================================
   DASHBOARD
===================================== */

function formatUptime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(
    (seconds % 3600) / 60
  );

  return `${hours} giờ ${minutes} phút`;
}

async function loadDashboard() {
  if (!ownerAuthenticated) return;

  try {
    const response = await fetch(
      "/api/owner/dashboard",
      {
        credentials: "same-origin"
      }
    );

    if (response.status === 401) {
      setOwnerStatus(false);
      return;
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không tải được bảng điều khiển."
      );
    }

    if (chatState) {
      chatState.checked =
        data.settings.chatEnabled;
    }

    if (
      systemPromptInput &&
      document.activeElement !== systemPromptInput
    ) {
      systemPromptInput.value =
        data.settings.systemPrompt;
    }

    if (messageCount) {
      messageCount.textContent =
        data.stats.totalMessages;
    }

    if (replyCount) {
      replyCount.textContent =
        data.stats.successfulReplies;
    }

    if (uptimeValue) {
      uptimeValue.textContent =
        formatUptime(data.stats.uptimeSeconds);
    }

  } catch (error) {
    if (settingsMessage) {
      settingsMessage.textContent = error.message;
    }
  }

  if (!dashboardTimer) {
    dashboardTimer = setInterval(
      loadDashboard,
      15000
    );
  }
}

/* =====================================
   SAVE SETTINGS
===================================== */

async function saveSettings() {
  if (!ownerAuthenticated) return;

  saveSettingsButton.disabled = true;

  settingsMessage.textContent = "Đang lưu...";

  try {
    const response = await fetch(
      "/api/owner/settings",
      {
        method: "POST",
        credentials: "same-origin",

        headers: {
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          chatEnabled: chatState.checked,
          systemPrompt: systemPromptInput.value
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không thể lưu cài đặt."
      );
    }

    settingsMessage.textContent =
      "Đã lưu cài đặt thành công.";

    await loadDashboard();

  } catch (error) {
    settingsMessage.textContent = error.message;

  } finally {
    saveSettingsButton.disabled = false;
  }
}

/* =====================================
   CHAT FORM
===================================== */

chatForm.addEventListener("submit", async event => {
  event.preventDefault();

  const text = messageInput.value;

  if (!text.trim()) return;

  messageInput.value = "";

  await sendMessage(text);
});

messageInput.addEventListener("keydown", event => {
  if (
    event.key === "Enter" &&
    !event.shiftKey
  ) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});

/* =====================================
   OWNER LOGIN / LOGOUT
===================================== */

ownerButton.addEventListener("click", async () => {
  if (ownerAuthenticated) {
    try {
      const response = await fetch(
        "/api/owner/logout",
        {
          method: "POST",
          credentials: "same-origin"
        }
      );

      if (!response.ok) {
        throw new Error("Đăng xuất thất bại.");
      }

      setOwnerStatus(false);

      messages = [];

      chatMessages.replaceChildren();

      welcome?.classList.remove("hidden");

    } catch (error) {
      alert(error.message);
    }

    return;
  }

  ownerError.textContent = "";
  ownerPassword.value = "";

  ownerModal.classList.remove("hidden");
});

/* =====================================
   CLOSE MODAL
===================================== */

closeModal.addEventListener("click", () => {
  ownerModal.classList.add("hidden");
});

ownerModal.addEventListener("click", event => {
  if (event.target === ownerModal) {
    ownerModal.classList.add("hidden");
  }
});

/* =====================================
   OWNER LOGIN FORM
===================================== */

ownerForm.addEventListener("submit", async event => {
  event.preventDefault();

  ownerError.textContent = "";

  try {
    const response = await fetch(
      "/api/owner/login",
      {
        method: "POST",
        credentials: "same-origin",

        headers: {
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          password: ownerPassword.value
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Đăng nhập thất bại."
      );
    }

    ownerModal.classList.add("hidden");

    ownerPassword.value = "";

    messages = [];

    chatMessages.replaceChildren();

    welcome?.classList.remove("hidden");

    setOwnerStatus(true);

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

/* =====================================
   SAVE SETTINGS BUTTON
===================================== */

saveSettingsButton.addEventListener(
  "click",
  saveSettings
);

/* =====================================
   SUGGESTIONS
===================================== */

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    messageInput.value = button.dataset.prompt;

    chatForm.requestSubmit();
  });
});

/* =====================================
   INITIALIZE
===================================== */

setOwnerStatus(false);

checkOwner();

loadLibraries().catch(error => {
  console.error(
    "CART3R library loading failed:",
    error
  );
});
