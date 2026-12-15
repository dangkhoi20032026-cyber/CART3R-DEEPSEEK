
let ownerAuthenticated = false;

function createOwnerLogin() {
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
          style="width:100%;padding:13px;box-sizing:border-box"
        >
        <button type="submit" style="
          width:100%;
          padding:13px;
          margin-top:12px;
          background:#c41414;
          color:white;
          border:0;
        ">LOGIN</button>
        <p id="ownerError" style="color:red"></p>
      </form>
    </div>
  `;

  Object.assign(overlay.style, {
    position:"fixed",
    inset:"0",
    zIndex:"99999",
    background:"#080808",
    display:"flex",
    justifyContent:"center",
    alignItems:"center"
  });

  document.body.append(overlay);

  $("#ownerLoginForm").addEventListener("submit", async e => {
    e.preventDefault();

    const button = e.currentTarget.querySelector("button");
    button.disabled = true;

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
      const data = await response.json();

      if (!response.ok) throw new Error(data.error);

      ownerAuthenticated = true;
      overlay.remove();
      showToast("OWNER ACCESS GRANTED");

    } catch (error) {
      $("#ownerError").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

async function initializeOwner() {
  try {
    const response = await fetch("/api/owner/status", {
      credentials:"same-origin"
    });

    const data = await response.json();

    if (response.ok && data.authenticated) {
      ownerAuthenticated = true;
      return;
    }
  } catch (error) {
    console.error(error);
  }

  createOwnerLogin();
}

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

function newConversation() {
  const chat = { id: crypto.randomUUID(), title: "New conversation", messages: [] };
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
    button.addEventListener("click", () => { activeId = chat.id; render(); });
    historyList.append(button);
  });
}
function render() {
  const chat = activeChat();
  const hasMessages = Boolean(chat?.messages.length);
  welcomeEl.style.display = hasMessages ? "none" : "block";
  messagesEl.classList.toggle("visible", hasMessages);
  messagesEl.replaceChildren();
  if (chat) chat.messages.forEach((message, index) => {
    messagesEl.append(createMessage(message, index));
  });
  renderHistory();
  window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
}
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
}
// Small safe Markdown subset: fenced code, inline code, bold, lists and paragraphs.
function formatText(text) {
  let escaped = escapeHtml(text);
  const blocks = [];
  escaped = escaped.replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const token = `@@CODE${blocks.length}@@`;
    blocks.push(`<pre><code>${code.trim()}</code></pre>`);
    return token;
  });
  escaped = escaped.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  const paragraphs = escaped.split(/\n{2,}/).map(part => {
    const codeToken = part.match(/^@@CODE(\d+)@@$/);
    if (codeToken) return blocks[Number(codeToken[1])];
    const lines = part.split("\n");
    if (lines.every(line => /^\s*[-*]\s+/.test(line))) {
      return `<ul>${lines.map(line => `<li>${line.replace(/^\s*[-*]\s+/, "")}</li>`).join("")}</ul>`;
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
      await navigator.clipboard.writeText(message.content);
      showToast("Response copied");
    });
    actions.append(copy);
    body.append(actions);
  }
  article.append(avatar, body);
  return article;
}
function showToast(text) {
  const toast = $("#toast");
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}
function setBusy(value) {
  busy = value;
  sendBtn.disabled = value;
  sendBtn.innerHTML = value ? '<span>…</span>' : '<span>↑</span>';
}
function addTyping() {
  const row = document.createElement("article");
  row.className = "message";
  row.id = "typingIndicator";
  row.innerHTML = '<div class="avatar">C</div><div class="message-body"><div class="message-role">CART3R AI</div><div class="typing"><span></span><span></span><span></span></div></div>';
  messagesEl.append(row);
  messagesEl.classList.add("visible");
  welcomeEl.style.display = "none";
}
async function sendMessage(text) {
  const prompt = text.trim();
  if (!prompt || busy) return;
  if (!activeChat()) newConversation();
  const chat = activeChat();
  chat.messages.push({ role: "user", content: prompt });
  if (chat.title === "New conversation") chat.title = prompt.slice(0, 36) + (prompt.length > 36 ? "…" : "");
  input.value = "";
  input.style.height = "auto";
  render();
  addTyping();
  setBusy(true);

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chat.messages.map(({ role, content }) => ({ role, content })) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    chat.messages.push({ role: "assistant", content: data.reply });
    $("#modelName").textContent = data.model || "DeepSeek";
  } catch (error) {
    chat.messages.push({ role: "assistant", content: `**Connection error**\n\n${error.message}` });
  } finally {
    $("#typingIndicator")?.remove();
    setBusy(false);
    render();
    input.focus();
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  sendMessage(input.value);
});
input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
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
  button.addEventListener("click", () => sendMessage(button.dataset.prompt));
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

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    $("#connectionLabel").textContent = data.configured ? "Ready · " + data.model : "API key not configured";
    $("#statusDot").classList.toggle("ok", data.configured);
    $("#modelName").textContent = data.model;
  } catch {
    $("#connectionLabel").textContent = "Server unavailable";
  }
}
newConversation();
checkHealth();
