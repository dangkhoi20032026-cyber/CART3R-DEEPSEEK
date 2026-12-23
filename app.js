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
let katexReady = null;

/* LOAD KATEX */
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = [...document.scripts].find(
      script => script.src === src
    );

    if (existing?.dataset.loaded === "true") {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.defer = true;

    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };

    script.onerror = () => {
      reject(new Error("Không tải được thư viện toán học."));
    };

    document.head.appendChild(script);
  });
}

function loadKatex() {
  if (katexReady) return katexReady;

  katexReady = (async () => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href =
      "https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.css";

    document.head.appendChild(css);

    const style = document.createElement("style");
    style.textContent = `
      .message .katex {
        font-size: 1.12em;
      }

      .message .katex-display {
        overflow-x: auto;
        overflow-y: hidden;
        padding: 10px 4px;
        margin: 12px 0;
        text-align: center;
      }

      .message .katex-display > .katex {
        white-space: normal;
      }

      .message .katex-display::-webkit-scrollbar {
        height: 4px;
      }

      .message .katex-error {
        color: #ff7777;
      }

      .message {
        overflow-wrap: anywhere;
      }
    `;

    document.head.appendChild(style);

    const base =
      "https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/";

    await loadScript(base + "katex.min.js");
    await loadScript(base + "contrib/auto-render.min.js");

    if (
      typeof window.katex === "undefined" ||
      typeof window.renderMathInElement !== "function"
    ) {
      throw new Error("Thư viện KaTeX chưa sẵn sàng.");
    }

    return true;
  })();

  return katexReady;
}

/* RENDER MATHEMATICS */
async function renderMath(element) {
  try {
    await loadKatex();

    if (!element.isConnected) return;

    window.renderMathInElement(element, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
        { left: "$", right: "$", display: false }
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
    console.warn("CART3R math renderer:", error.message);
  }
}

/* ROLE MANAGEMENT */
function setOwnerStatus(authenticated) {
  ownerAuthenticated = authenticated;

  roleBadge.textContent = authenticated ? "OWNER" : "USER";
  roleBadge.classList.toggle("owner", authenticated);

  ownerButton.textContent = authenticated
    ? "OWNER LOGOUT"
    : "OWNER LOGIN";

  ownerPanel.classList.toggle("hidden", !authenticated);

  document.body.classList.toggle("owner-mode", authenticated);
  document.body.classList.toggle("user-mode", !authenticated);

  const welcomeTitle = welcome.querySelector("h1");
  const welcomeDescription = welcome.querySelector("p");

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

/* ADD MESSAGE */
function addMessage(role, content) {
  welcome.classList.add("hidden");

  const element = document.createElement("div");
  element.className = `message ${role}`;

  // Dùng textContent để không thực thi HTML từ AI.
  // KaTeX sẽ chỉ xử lý các dấu phân cách công thức.
  element.textContent = String(content ?? "");

  chatMessages.appendChild(element);

  if (role === "assistant") {
    renderMath(element);
  }

  element.scrollIntoView({
    behavior: "smooth",
    block: "end"
  });

  return element;
}

/* CHECK OWNER */
async function checkOwner() {
  try {
    const response = await fetch("/api/owner/status", {
      credentials: "same-origin"
    });

    setOwnerStatus(response.ok);
  } catch {
    setOwnerStatus(false);
  }
}

/* SEND MESSAGE */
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
    const response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ messages })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không thể gửi tin nhắn."
      );
    }

    // Lưu câu trả lời gốc, không biến đổi LaTeX.
    messages.push({
      role: "assistant",
      content: data.reply
    });

    loading.textContent = data.reply;

    if (data.role === "OWNER" && ownerAuthenticated) {
      loading.classList.add("owner-reply");
    } else {
      loading.classList.remove("owner-reply");
    }

    await renderMath(loading);

  } catch (error) {
    loading.textContent = "Lỗi: " + error.message;
    messages.pop();
  } finally {
    sending = false;
    sendButton.disabled = false;
    messageInput.focus();

    if (ownerAuthenticated) {
      loadDashboard();
    }
  }
}

/* DASHBOARD */
function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);

  return `${h} giờ ${m} phút`;
}

async function loadDashboard() {
  if (!ownerAuthenticated) return;

  try {
    const response = await fetch("/api/owner/dashboard", {
      credentials: "same-origin"
    });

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

    chatState.checked = data.settings.chatEnabled;

    if (document.activeElement !== systemPromptInput) {
      systemPromptInput.value = data.settings.systemPrompt;
    }

    messageCount.textContent = data.stats.totalMessages;
    replyCount.textContent = data.stats.successfulReplies;

    uptimeValue.textContent = formatUptime(
      data.stats.uptimeSeconds
    );

  } catch (error) {
    settingsMessage.textContent = error.message;
  }

  if (!dashboardTimer) {
    dashboardTimer = setInterval(loadDashboard, 15000);
  }
}

/* SAVE SETTINGS */
async function saveSettings() {
  if (!ownerAuthenticated) return;

  saveSettingsButton.disabled = true;
  settingsMessage.textContent = "Đang lưu...";

  try {
    const response = await fetch("/api/owner/settings", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chatEnabled: chatState.checked,
        systemPrompt: systemPromptInput.value
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không thể lưu cài đặt."
      );
    }

    settingsMessage.textContent = "Đã lưu cài đặt.";

    await loadDashboard();

  } catch (error) {
    settingsMessage.textContent = error.message;
  } finally {
    saveSettingsButton.disabled = false;
  }
}

/* CHAT FORM */
chatForm.addEventListener("submit", async event => {
  event.preventDefault();

  const text = messageInput.value;

  if (!text.trim()) return;

  messageInput.value = "";

  await sendMessage(text);
});

messageInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});

/* OWNER LOGIN / LOGOUT */
ownerButton.addEventListener("click", async () => {
  if (ownerAuthenticated) {
    try {
      const response = await fetch("/api/owner/logout", {
        method: "POST",
        credentials: "same-origin"
      });

      if (!response.ok) {
        throw new Error("Đăng xuất thất bại.");
      }

      setOwnerStatus(false);

      messages = [];
      chatMessages.replaceChildren();
      welcome.classList.remove("hidden");

    } catch {
      alert("Không thể đăng xuất. Hãy thử lại.");
    }

    return;
  }

  ownerError.textContent = "";
  ownerPassword.value = "";
  ownerModal.classList.remove("hidden");
});

/* CLOSE MODAL */
closeModal.addEventListener("click", () => {
  ownerModal.classList.add("hidden");
});

ownerModal.addEventListener("click", event => {
  if (event.target === ownerModal) {
    ownerModal.classList.add("hidden");
  }
});

/* OWNER LOGIN FORM */
ownerForm.addEventListener("submit", async event => {
  event.preventDefault();

  ownerError.textContent = "";

  try {
    const response = await fetch("/api/owner/login", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        password: ownerPassword.value
      })
    });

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
    welcome.classList.remove("hidden");

    setOwnerStatus(true);

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

/* SAVE SETTINGS BUTTON */
saveSettingsButton.addEventListener("click", saveSettings);

/* SUGGESTIONS */
document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    messageInput.value = button.dataset.prompt;
    chatForm.requestSubmit();
  });
});

/* INITIALIZE */
setOwnerStatus(false);
checkOwner();

// Tải sẵn KaTeX để lần trả lời đầu tiên hiển thị nhanh hơn.
loadKatex().catch(error => {
  console.warn("KaTeX loading failed:", error.message);
});
