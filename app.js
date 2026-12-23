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

/* FORMAT CÔNG THỨC - ẨN MÃ LATEX */
function formatAssistantText(value) {
  let text = String(value ?? "");

  // Xóa dấu mở/đóng công thức LaTeX
  text = text
    .replace(/\\\[((?:.|\n)*?)\\\]/g, "$1")
    .replace(/\\\(((?:.|\n)*?)\\\)/g, "$1")
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/\$([^\n$]+)\$/g, "$1");

  // Phân số đơn giản
  text = text.replace(
    /\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
    "$1/$2"
  );

  // Căn bậc hai
  text = text.replace(
    /\\sqrt\s*\{([^{}]*)\}/g,
    "√($1)"
  );

  // Chữ trong công thức
  text = text.replace(
    /\\text\s*\{([^{}]*)\}/g,
    "$1"
  );

  text = text.replace(
    /\\(?:mathrm|mathbf|mathit)\s*\{([^{}]*)\}/g,
    "$1"
  );

  // Các ký hiệu toán học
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

  // Xóa các lệnh định dạng còn sót lại
  text = text.replace(
    /\\(?:quad|qquad|,|;|!|:)/g,
    " "
  );

  // Bỏ dấu escape trước ngoặc nhọn
  text = text.replace(/\\([{}])/g, "$1");

  // Làm sạch khoảng trắng
  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text;
}

function setOwnerStatus(authenticated) {
  ownerAuthenticated = authenticated;
  roleBadge.textContent = authenticated ? "OWNER" : "USER";
  roleBadge.classList.toggle("owner", authenticated);
  ownerButton.textContent = authenticated ? "OWNER LOGOUT" : "OWNER LOGIN";
  ownerPanel.classList.toggle("hidden", !authenticated);

  if (authenticated) {
    loadDashboard();
  } else if (dashboardTimer) {
    clearInterval(dashboardTimer);
    dashboardTimer = null;
  }
}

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

    // Hiển thị câu trả lời đã định dạng
    loading.textContent = formatAssistantText(data.reply);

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
      return setOwnerStatus(false);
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

async function saveSettings() {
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

ownerButton.addEventListener("click", async () => {
  if (ownerAuthenticated) {
    try {
      await fetch("/api/owner/logout", {
        method: "POST",
        credentials: "same-origin"
      });

      setOwnerStatus(false);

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
    setOwnerStatus(true);

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

saveSettingsButton.addEventListener("click", saveSettings);

checkOwner();

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    messageInput.value = button.dataset.prompt;
    chatForm.requestSubmit();
  });
});
