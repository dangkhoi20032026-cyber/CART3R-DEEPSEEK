
let ownerAuthenticated = false;

const $ = (selector) => document.querySelector(selector);

const messagesEl = $("#messages");
const welcomeEl = $("#welcome");
const form = $("#chatForm");
const input = $("#promptInput");
const sendBtn = $("#sendBtn");
const historyList = $("#historyList");

let conversations = [];
let activeId = null;
let busy = false;

// ===============================
// CART3R OWNER LOGIN
// ===============================

function createOwnerLogin() {
  if ($("#ownerLogin")) return;

  const overlay = document.createElement("div");
  overlay.id = "ownerLogin";

  overlay.innerHTML = `
    <div style="
      background:#151515;
      color:white;
      padding:30px;
      border:1px solid #c41414;
      border-radius:15px;
      width:85%;
      max-width:350px;
      text-align:center;
      font-family:Arial;
    ">
      <h1 style="color:#ff3030">CART3R</h1>
      <h2>OWNER ACCESS</h2>

      <form id="ownerLoginForm">
        <input
          id="ownerPassword"
          type="password"
          placeholder="OWNER PASSWORD"
          required
          autocomplete="current-password"
          style="width:100%;padding:13px;box-sizing:border-box"
        >

        <button type="submit" style="
          width:100%;
          padding:13px;
          margin-top:12px;
          background:#c41414;
          color:white;
          border:0;
          cursor:pointer;
        ">LOGIN</button>

        <p id="ownerError" style="color:#ff5555"></p>
      </form>
    </div>
  `;

  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    zIndex: "99999",
    background: "#080808",
    display: "flex",
    justifyContent: "center",
    alignItems: "center"
  });

  document.body.append(overlay);

  $("#ownerLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const button = e.currentTarget.querySelector("button");
    const passwordInput = $("#ownerPassword");
    const errorText = $("#ownerError");

    button.disabled = true;
    button.textContent = "VERIFYING...";
    errorText.textContent = "";

    try {
      const response = await fetch("/api/owner/login", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          password: passwordInput.value
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "OWNER LOGIN FAILED");
      }

      ownerAuthenticated = true;
      passwordInput.value = "";
      overlay.remove();

      showToast("OWNER ACCESS GRANTED");

    } catch (error) {
      errorText.textContent = error.message;
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "LOGIN";
      }
    }
  });
}

async function initializeOwner() {
  try {
    const response = await fetch("/api/owner/status", {
      credentials: "same-origin"
    });

    const data = await response.json().catch(() => ({}));

    if (response.ok && data.authenticated === true) {
      ownerAuthenticated = true;
      return;
    }
  } catch (error) {
    console.error("OWNER STATUS ERROR:", error);
  }

  ownerAuthenticated = false;
  createOwnerLogin();
}

// ===============================
// CONVERSATIONS
// ===============================

function newConversation() {
  const chat = {
    id: crypto.randomUUID(),
    title: "New conversation",
    messages: []
  };

  conversations.unshift(chat);
  activeId = chat.id;

  render();
  input.focus();
}

function activeChat() {
  return conversations.find(c => c.id === activeId);
}

function renderHistory() {
  historyList.replaceChildren();

  conversations.forEach(chat => {
    const button = document.createElement("button");

    button.className = "history-item";
    button.textContent = chat.title;
    button.title = chat.title;

    button.addEventListener("click", () => {
      activeId = chat.id;
      render();
    });

    historyList.append(button);
  });
}

function render() {
  const chat = activeChat();
  const hasMessages = Boolean(chat?.messages.length);

  welcomeEl.style.display = hasMessages ? "none" : "block";
  messagesEl.classList.toggle("visible", hasMessages);
  messagesEl.replaceChildren();

  if (chat) {
    chat.messages.forEach((message, index) => {
      messagesEl.append(createMessage(message, index));
    });
  }

  renderHistory();

  window.scrollTo({
    top: document.body.scrollHeight,
    behavior: "smooth"
  });
}

// ===============================
// MESSAGE FORMATTING
// ===============================

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}

function formatText(text) {
  let escaped = escapeHtml(text);
  const blocks = [];

  escaped = escaped.replace(
    /```([\w-]*)\n?([\s\S]*?)```/g,
    (_match, lang, code) => {
      const token = `@@CODE${blocks.length}@@`;
      blocks.push(`<pre><code>${code.trim()}</code></pre>`);
      return token;
    }
  );

  escaped = escaped.replace(
    /`([^`\n]+)`/g,
    "<code>$1</code>"
  );

  escaped = escaped.replace(
    /\*\*([^*]+)\*\*/g,
    "<strong>$1</strong>"
  );

  const paragraphs = escaped.split(/\n{2,}/).map(part => {
    const codeToken = part.match(/^@@CODE(\d+)@@$/);

    if (codeToken) {
      return blocks[Number(codeToken[1])];
    }

    const lines = part.split("\n");

    if (lines.every(line => /^\s*[-*]\s+/.test(line))) {
      return `<ul>${lines.map(line =>
        `<li>${line.replace(/^\s*[-*]\s+/, "")}</li>`
      ).join("")}</ul>`;
    }

    return `<p>${part.replace(/\n/g, "<br>")}</p>`;
  });

  return paragraphs.join("");
}

function createMessage(message, index) {
  const article = document.createElement("article");
  article.className = `message ${message.role}`;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = message.role === "user" ? "Y" : "C";

  const body = document.createElement("div");
  body.className = "message-body";

  const role = document.createElement("div");
  role.className = "message-role";
  role.textContent = message.role === "user" ? "YOU" : "CART3R AI";

  const content = document.createElement("div");
  content.className = "message-content";
  content.innerHTML = formatText(message.content);

  body.append(role, content);

  if (message.role === "assistant") {
    const actions = document.createElement("div");
    actions.className = "message-actions";

    const copy = document.createElement("button");
    copy.className = "copy-btn";
    copy.textContent = "Copy response";

    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(message.content);
        showToast("Response copied");
      } catch {
        showToast("Could not copy response");
      }
    });

    actions.append(copy);
    body.append(actions);
  }

  article.append(avatar, body);

  return article;
}

// ===============================
// TOAST AND LOADING
// ===============================

function showToast(text) {
  const toast = $("#toast");

  if (!toast) return;

  toast.textContent = text;
  toast.classList.add("show");

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2200);
}

function setBusy(value) {
  busy = value;

  sendBtn.disabled = value;
  sendBtn.innerHTML = value
    ? "<span>…</span>"
    : "<span>↑</span>";
}

function addTyping() {
  const row = document.createElement("article");

  row.className = "message";
  row.id = "typingIndicator";

  row.innerHTML = `
    <div class="avatar">C</div>
    <div class="message-body">
      <div class="message-role">CART3R AI</div>
      <div class="typing">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </div>
  `;

  messagesEl.append(row);
  messagesEl.classList.add("visible");
  welcomeEl.style.display = "none";
}

// ===============================
// SEND MESSAGE
// ===============================

async function sendMessage(text) {
  const prompt = text.trim();

  if (!prompt || busy) return;

  if (!activeChat()) {
    newConversation();
  }

  const chat = activeChat();

  chat.messages.push({
    role: "user",
    content: prompt
  });

  if (chat.title === "New conversation") {
    chat.title =
      prompt.slice(0, 36) +
      (prompt.length > 36 ? "…" : "");
  }

  input.value = "";
  input.style.height = "auto";

  render();
  addTyping();
  setBusy(true);

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messages: chat.messages.map(({ role, content }) => ({
          role,
          content
        }))
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        ownerAuthenticated = false;
        createOwnerLogin();
      }

      throw new Error(
        data.error || `Request failed (${response.status})`
      );
    }

    chat.messages.push({
      role: "assistant",
      content: data.reply || "No response received."
    });

    $("#modelName").textContent = data.model || "CART3R";

  } catch (error) {
    chat.messages.push({
      role: "assistant",
      content: `**Connection error**\n\n${error.message}`
    });
  } finally {
    $("#typingIndicator")?.remove();

    setBusy(false);
    render();
    input.focus();
  }
}

// ===============================
// EVENT LISTENERS
// ===============================

form.addEventListener("submit", event => {
  event.preventDefault();
  sendMessage(input.value);
});

input.addEventListener("input", () => {
  input.style.height = "auto";

  input.style.height =
    `${Math.min(input.scrollHeight, 180)}px`;
});

input.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

$("#newChat").addEventListener("click", newConversation);

$("#clearHistory").addEventListener("click", () => {
  if (!activeChat()) return;

  activeChat().messages = [];
  activeChat().title = "New conversation";

  render();
  showToast("Current conversation cleared");
});

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    sendMessage(button.dataset.prompt);
  });
});

$("#menuBtn").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#scrim").classList.add("show");
});

function closeSidebar() {
  $("#sidebar").classList.remove("open");
  $("#scrim").classList.remove("show");
}

$("#closeSidebar").addEventListener("click", closeSidebar);
$("#scrim").addEventListener("click", closeSidebar);

// ===============================
// SERVER HEALTH
// ===============================

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();

    const configured = Boolean(data.configured);

    $("#connectionLabel").textContent = configured
      ? "Ready · " + data.model
      : "API key not configured";

    $("#statusDot").classList.toggle("ok", configured);

    $("#modelName").textContent = data.model || "CART3R";

  } catch {
    $("#connectionLabel").textContent = "Server unavailable";
  }
}

// ===============================
// START CART3R
// ===============================

newConversation();
initializeOwner();
checkHealth();
