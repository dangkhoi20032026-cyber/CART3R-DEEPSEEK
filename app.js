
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

let ownerAuthenticated = false;
let messages = [];
let sending = false;

function setOwnerStatus(authenticated) {
  ownerAuthenticated = authenticated;

  roleBadge.textContent = authenticated ? "OWNER" : "USER";
  roleBadge.classList.toggle("owner", authenticated);
  ownerButton.textContent = authenticated ? "OWNER LOGOUT" : "OWNER LOGIN";
}

function addMessage(role, content) {
  welcome.classList.add("hidden");

  const element = document.createElement("div");
  element.className = `message ${role}`;
  element.textContent = content;

  chatMessages.appendChild(element);
  element.scrollIntoView({ behavior: "smooth", block: "end" });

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

  const loading = addMessage("assistant", "CART3R đang suy nghĩ...");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messages
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không thể gửi tin nhắn.");
    }

    loading.textContent = data.reply;

    messages.push({
      role: "assistant",
      content: data.reply
    });

  } catch (error) {
    loading.textContent = "Lỗi: " + error.message;
  } finally {
    sending = false;
    sendButton.disabled = false;
    messageInput.focus();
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
      throw new Error(data.error || "Đăng nhập thất bại.");
    }

    setOwnerStatus(true);
    ownerModal.classList.add("hidden");
    ownerPassword.value = "";

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

checkOwner();

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    const prompt = button.dataset.prompt;
    messageInput.value = prompt;
    chatForm.requestSubmit();
  });
});
