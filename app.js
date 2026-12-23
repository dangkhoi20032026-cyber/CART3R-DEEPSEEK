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

/* FORMAT CÔNG THỨC */
function formatAssistantText(value) {
  let text = String(value ?? "");

  text = text
    .replace(/\\\[((?:.|\n)*?)\\\]/g, "$1")
    .replace(/\\\(((?:.|\n)*?)\\\)/g, "$1")
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/\$([^\n$]+)\$/g, "$1");

  text = text.replace(
    /\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
    "($1)/($2)"
  );

  text = text.replace(
    /\\sqrt\s*\{([^{}]*)\}/g,
    "√($1)"
  );

  text = text.replace(
    /\\text\s*\{([^{}]*)\}/g,
    "$1"
  );

  text = text.replace(
    /\\(?:mathrm|mathbf|mathit)\s*\{([^{}]*)\}/g,
    "$1"
  );

  const symbols = [
    [/\\times\b/g, "×"],
    [/\\div\b/g, "÷"],
    [/\\cdot\b/g, "·"],
    [/\\pm\b/g, "±"],
    [/\\leq\b|\\le\b/g, "≤"],
    [/\\geq\b|\\ge\b/g, "≥"],
    [/\\neq\b/g, "≠"],
    [/\\approx\b/g, "≈"],
    [/\\pi\b/g, "π"],
    [/\\infty\b/g, "∞"],
    [/\\rightarrow\b/g, "→"],
    [/\\left\b|\\right\b/g, ""]
  ];

  for (const [pattern, replacement] of symbols) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(
    /\\(?:quad|qquad|,|;|!|:)/g,
    " "
  );

  text = text.replace(/\\([{}])/g, "$1");

  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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

  document.body.classList.toggle(
    "owner-mode",
    authenticated
  );

  document.body.classList.toggle(
    "user-mode",
    !authenticated
  );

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

/* CHAT MESSAGE */
function addMessage(role, content) {
  welcome.classList.add("hidden");

  const element = document.createElement("div");
  element.className = `message ${role}`;

  element.textContent = role === "assistant"
    ? formatAssistantText(content)
    : content;

  chatMessages.appendChild(element);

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

/* SEND CHAT */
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

    loading.textContent = formatAssistantText(data.reply);

    if (data.role === "OWNER" && ownerAuthenticated) {
      loading.classList.add("owner-reply");
    } else {
      loading.classList.remove("owner-reply");
    }

    messages.push({
      role: "assistant",
      content: data.reply
    });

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

/* SAVE OWNER SETTINGS */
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

      // Không giữ lịch sử chat OWNER khi chuyển sang USER.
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

    // Xóa lịch sử USER để không trộn hai phiên.
    messages = [];
    chatMessages.replaceChildren();
    welcome.classList.remove("hidden");

    setOwnerStatus(true);

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

/* SETTINGS BUTTON */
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
