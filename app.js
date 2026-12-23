const $ = selector => document.querySelector(selector);

const speechSupported =
  "speechSynthesis" in window &&
  "SpeechSynthesisUtterance" in window;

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

const imageInput = $("#imageInput");
const cameraButton = $("#cameraButton");
const imagePreview = $("#imagePreview");
const previewImage = $("#previewImage");
const removeImageButton = $("#removeImageButton");
const recordButton = $("#recordButton");
const speakButton = $("#speakButton");
const toolStatus = $("#toolStatus");
const readLastButton = $("#readLastButton");

let ownerAuthenticated = false;
let messages = [];
let sending = false;
let dashboardTimer = null;
let librariesReady = null;
let libraryLoaders = new Map();

let selectedImage = null;
let mediaRecorder = null;
let audioChunks = [];
let recording = false;

let autoSpeak = false;
let latestAssistantText = "";
let speechVoices = [];

/* LIBRARIES */

function loadScript(src) {
  if (libraryLoaders.has(src)) {
    return libraryLoaders.get(src);
  }

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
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

    await loadScript(base + "marked@15.0.12/marked.min.js");
    await loadScript(base + "dompurify@3.2.6/dist/purify.min.js");

    if (!$("#cart3r-katex-css")) {
      const css = document.createElement("link");
      css.id = "cart3r-katex-css";
      css.rel = "stylesheet";
      css.href = base + "katex@0.16.22/dist/katex.min.css";
      document.head.appendChild(css);
    }

    await loadScript(base + "katex@0.16.22/dist/katex.min.js");
    await loadScript(base + "katex@0.16.22/dist/contrib/auto-render.min.js");

    if (!window.marked || !window.DOMPurify || !window.renderMathInElement) {
      throw new Error("Thư viện hiển thị chưa sẵn sàng.");
    }
  })();

  try {
    await librariesReady;
  } catch (error) {
    librariesReady = null;
    throw error;
  }
}

/* MATH */

function normalizeMathSource(source) {
  let text = String(source ?? "");

  text = text.replace(
    /\\sqrt\s*\{\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\}/g,
    (_, a, b) => String.raw`\sqrt{\frac{${a}}{${b}}}`
  );

  text = text.replace(
    /√\(\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\)/g,
    (_, a, b) => String.raw`\sqrt{\frac{${a}}{${b}}}`
  );

  text = text.replace(
    /(?<!\\)\b(x\s*=\s*)?([±+\-]?)\s*√\(\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*\)/g,
    (_, variable = "", sign = "", a, b) => {
      const prefix = variable ? "x=" : "";
      const mathSign = sign === "±" ? String.raw`\pm` : sign;
      return String.raw`\(${prefix}${mathSign}\sqrt{\frac{${a}}{${b}}}\)`;
    }
  );

  return text;
}

function protectMath(source) {
  const formulas = [];

  const pattern =
    /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$[^$\n]+\$/g;

  const text = source.replace(pattern, formula => {
    const index = formulas.push(formula) - 1;
    return `CART3RMATHTOKEN${index}END`;
  });

  return { text, formulas };
}

function restoreMath(html, formulas) {
  return html.replace(/CART3RMATHTOKEN(\d+)END/g, (match, index) => {
    const formula = formulas[Number(index)];

    return formula === undefined
      ? match
      : formula
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
  });
}

async function renderAssistantMessage(element, content) {
  const source = normalizeMathSource(content);

  try {
    await loadLibraries();

    if (!element.isConnected) return;

    const protectedResult = protectMath(source);

    const markdownHTML = window.marked.parse(protectedResult.text, {
      gfm: true,
      breaks: true
    });

    const restoredHTML = restoreMath(
      markdownHTML,
      protectedResult.formulas
    );

    const safeHTML = window.DOMPurify.sanitize(restoredHTML, {
      USE_PROFILES: { html: true }
    });

    element.innerHTML = safeHTML;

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
    console.error("CART3R renderer:", error);
    element.textContent = source;
  }
}

/* ROLE */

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

  const title = welcome.querySelector("h1");
  const description = welcome.querySelector("p");

  if (title) {
    title.innerHTML = authenticated
      ? "CART3R<span>.JAILBREAK</span>"
      : "CART3R<span>.AI</span>";
  }

  if (description) {
    description.textContent = authenticated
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

/* MESSAGES */

function addMessage(role, content, imageUrl = null) {
  welcome.classList.add("hidden");

  const element = document.createElement("div");
  element.className = `message ${role}`;

  if (imageUrl && role === "user") {
    const image = document.createElement("img");
    image.className = "message-image";
    image.src = imageUrl;
    image.alt = "Ảnh người dùng gửi";
    element.appendChild(image);
  }

  if (role === "assistant") {
    element.textContent = String(content ?? "");
    renderAssistantMessage(element, content);
  } else {
    const text = document.createElement("div");
    text.textContent = String(content ?? "");
    element.appendChild(text);
  }

  chatMessages.appendChild(element);
  element.scrollIntoView({ behavior: "smooth", block: "end" });

  return element;
}

function stopSpeech() {
  if (window.Cart3rTTS &&
      typeof window.Cart3rTTS.stop === "function") {
    try {
      window.Cart3rTTS.stop();
    } catch (error) {
      console.error("Android TTS stop:", error);
    }
  }

  if (speechSupported) {
    speechSynthesis.cancel();
  }
}

function clearChat() {
  messages = [];
  latestAssistantText = "";

  chatMessages.replaceChildren();
  welcome.classList.remove("hidden");

  if (readLastButton) {
    readLastButton.disabled = true;
  }

  stopSpeech();
}

/* IMAGE */

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Không đọc được ảnh."));

    reader.readAsDataURL(file);
  });
}

async function compressImage(file) {
  if (!file.type.startsWith("image/")) {
    throw new Error("File được chọn không phải ảnh.");
  }

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.");
  }

  const originalData = await fileToDataURL(file);
  const image = new Image();

  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("Không mở được ảnh."));
    image.src = originalData;
  });

  const maxSide = 1600;

  const scale = Math.min(
    1,
    maxSide / Math.max(image.width, image.height)
  );

  const canvas = document.createElement("canvas");

  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);

  const context = canvas.getContext("2d");

  context.drawImage(
    image,
    0,
    0,
    canvas.width,
    canvas.height
  );

  return canvas.toDataURL("image/jpeg", 0.82);
}

function showSelectedImage(dataUrl) {
  selectedImage = dataUrl;

  previewImage.src = dataUrl;
  imagePreview.classList.remove("hidden");

  toolStatus.textContent =
    "Đã chọn ảnh. Nhập câu hỏi rồi nhấn GỬI.";

  messageInput.required = false;
}

async function processImageFile(file) {
  if (!file) return;

  try {
    toolStatus.textContent = "Đang xử lý ảnh...";

    const imageData = await compressImage(file);

    showSelectedImage(imageData);

  } catch (error) {
    selectedImage = null;
    toolStatus.textContent = error.message;
  }
}

/* GALLERY */

const galleryButton = document.createElement("button");

galleryButton.type = "button";
galleryButton.id = "galleryButton";
galleryButton.textContent = "🖼 ẢNH";
galleryButton.title = "Chọn ảnh từ thư viện";

galleryButton.addEventListener("click", () => {
  imageInput.removeAttribute("capture");
  imageInput.click();
});

cameraButton.textContent = "📷 CAMERA";
cameraButton.title = "Chụp ảnh bằng camera";

cameraButton.addEventListener("click", () => {
  if (
    window.Cart3rTTS &&
    typeof window.Cart3rTTS.openCamera === "function"
  ) {
    toolStatus.textContent = "Đang mở camera...";

    try {
      window.Cart3rTTS.openCamera();
    } catch (error) {
      toolStatus.textContent = "Không mở được camera.";
    }
  } else {
    imageInput.setAttribute("capture", "environment");
    imageInput.click();
  }
});

cameraButton.parentNode.insertBefore(
  galleryButton,
  cameraButton
);

imageInput.addEventListener("change", async () => {
  const file = imageInput.files?.[0];

  if (!file) return;

  await processImageFile(file);
  imageInput.value = "";
});

/* CAMERA IMAGE FROM ANDROID */

window.cart3rReceiveCameraImage = function(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) {
    toolStatus.textContent = "Ảnh camera không hợp lệ.";
    return;
  }

  const image = new Image();

  image.onload = () => {
    const canvas = document.createElement("canvas");

    const maxSide = 1600;
    const scale = Math.min(
      1,
      maxSide / Math.max(image.width, image.height)
    );

    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);

    const context = canvas.getContext("2d");

    context.drawImage(
      image,
      0,
      0,
      canvas.width,
      canvas.height
    );

    showSelectedImage(
      canvas.toDataURL("image/jpeg", 0.82)
    );
  };

  image.onerror = () => {
    toolStatus.textContent = "Không xử lý được ảnh camera.";
  };

  image.src = dataUrl;
};

function clearSelectedImage() {
  selectedImage = null;

  imageInput.value = "";
  previewImage.removeAttribute("src");

  imagePreview.classList.add("hidden");
  messageInput.required = true;
}

removeImageButton.addEventListener(
  "click",
  clearSelectedImage
);

/* SEND CHAT */

async function sendMessage(text, imageData = null) {
  if (sending || (!text.trim() && !imageData)) return;

  sending = true;

  sendButton.disabled = true;
  cameraButton.disabled = true;
  galleryButton.disabled = true;

  const cleanText = text.trim() ||
    "Hãy đọc nội dung trong ảnh và giải thích chi tiết.";

  messages.push({
    role: "user",
    content: cleanText
  });

  addMessage("user", cleanText, imageData);

  const loading = addMessage(
    "assistant",
    "CART3R đang phân tích..."
  );

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messages,
        image: imageData
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không thể gửi tin nhắn."
      );
    }

    const reply = String(data.reply ?? "");

    messages.push({
      role: "assistant",
      content: reply
    });

    latestAssistantText = reply;

    if (readLastButton) {
      readLastButton.disabled = !reply.trim();
    }

    loading.classList.toggle(
      "owner-reply",
      data.role === "OWNER" && ownerAuthenticated
    );

    await renderAssistantMessage(loading, reply);

    if (autoSpeak) {
      speakText(reply);
    }

  } catch (error) {
    loading.textContent = "Lỗi: " + error.message;

    if (messages[messages.length - 1]?.role === "user") {
      messages.pop();
    }

  } finally {
    sending = false;

    sendButton.disabled = false;
    cameraButton.disabled = false;
    galleryButton.disabled = false;

    messageInput.focus();

    if (ownerAuthenticated) {
      loadDashboard();
    }
  }
}

chatForm.addEventListener("submit", async event => {
  event.preventDefault();

  const text = messageInput.value;
  const image = selectedImage;

  if (!text.trim() && !image) return;

  messageInput.value = "";
  clearSelectedImage();

  await sendMessage(text, image);
});

messageInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});

/* MICROPHONE */

function getSupportedAudioType() {
  if (!window.MediaRecorder) return "";

  const types = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4"
  ];

  return types.find(type =>
    MediaRecorder.isTypeSupported(type)
  ) || "";
}

function getMicrophoneErrorMessage(error) {
  const errorName = error?.name || "UnknownError";
  const errorMessage = error?.message || "Không có chi tiết.";

  const messages = {
    NotAllowedError:
      "Android hoặc WebView đang từ chối quyền micro.",
    PermissionDeniedError:
      "Quyền micro đã bị từ chối.",
    NotFoundError:
      "Không tìm thấy microphone trên thiết bị.",
    NotReadableError:
      "Micro đang bị ứng dụng khác sử dụng hoặc không thể mở.",
    OverconstrainedError:
      "Cấu hình micro không được thiết bị hỗ trợ.",
    SecurityError:
      "Trang web không được phép truy cập micro."
  };

  return (
    (messages[errorName] || "Không thể mở micro.") +
    " [" + errorName + "] " +
    errorMessage
  );
}

recordButton.addEventListener("click", async () => {
  if (recording) {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
    return;
  }

  if (!window.isSecureContext) {
    toolStatus.textContent =
      "Micro cần kết nối HTTPS an toàn.";

    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    toolStatus.textContent =
      "WebView không cung cấp API getUserMedia.";

    return;
  }

  if (!window.MediaRecorder) {
    toolStatus.textContent =
      "Thiết bị không hỗ trợ MediaRecorder.";

    return;
  }

  recordButton.disabled = true;
  toolStatus.textContent = "Đang yêu cầu quyền truy cập micro...";

  try {
    if (
      window.Cart3rTTS &&
      typeof window.Cart3rTTS.requestMicrophonePermission === "function"
    ) {
      try {
        window.Cart3rTTS.requestMicrophonePermission();
      } catch (bridgeError) {
        console.warn("Android microphone bridge:", bridgeError);
      }
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    const mimeType = getSupportedAudioType();

    mediaRecorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined
    );

    audioChunks = [];
    recording = true;

    mediaRecorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };

    mediaRecorder.onerror = event => {
      console.error("MediaRecorder error:", event.error);

      toolStatus.textContent =
        "Lỗi ghi âm: " +
        (event.error?.message || "Không xác định.");
    };

    mediaRecorder.onstop = async () => {
      recording = false;

      recordButton.classList.remove("recording");
      recordButton.textContent = "🎙 MIC";

      stream.getTracks().forEach(track => track.stop());

      const blob = new Blob(audioChunks, {
        type: mediaRecorder.mimeType || "audio/webm"
      });

      if (!blob.size) {
        toolStatus.textContent = "Không thu được âm thanh.";
        return;
      }

      if (blob.size > 20 * 1024 * 1024) {
        toolStatus.textContent =
          "Bản ghi quá lớn. Hãy ghi âm ngắn hơn.";

        return;
      }

      await transcribeAudio(blob);
    };

    mediaRecorder.start();

    recordButton.classList.add("recording");
    recordButton.textContent = "⏹ DỪNG";

    toolStatus.textContent =
      "Đang ghi âm... Nhấn DỪNG khi nói xong.";

  } catch (error) {
    console.error("CART3R MICROPHONE ERROR:", error);

    toolStatus.textContent =
      getMicrophoneErrorMessage(error);

  } finally {
    recordButton.disabled = false;
  }
});

/* TRANSCRIBE AUDIO */

async function transcribeAudio(blob) {
  toolStatus.textContent =
    "Đang chuyển giọng nói thành văn bản...";

  recordButton.disabled = true;

  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve(reader.result);
      reader.onerror = () =>
        reject(new Error("Không đọc được bản ghi."));

      reader.readAsDataURL(blob);
    });

    const response = await fetch("/api/transcribe", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        audio: dataUrl
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Không nhận dạng được giọng nói."
      );
    }

    messageInput.value = data.text.trim();
    messageInput.focus();

    toolStatus.textContent =
      "Đã nhận dạng giọng nói. Kiểm tra câu chữ rồi nhấn GỬI.";

  } catch (error) {
    toolStatus.textContent = error.message;

  } finally {
    recordButton.disabled = false;
  }
}

/* TEXT TO SPEECH */

function loadSpeechVoices() {
  if (!speechSupported) return;

  speechVoices = speechSynthesis.getVoices();
}

if (speechSupported) {
  loadSpeechVoices();

  speechSynthesis.addEventListener(
    "voiceschanged",
    loadSpeechVoices
  );
}

function cleanTextForSpeech(text) {
  let clean = String(text ?? "");

  clean = clean.replace(
    /```[\s\S]*?```/g,
    "Có đoạn mã được đính kèm."
  );

  clean = clean.replace(/`([^`]+)`/g, "$1");

  clean = clean.replace(
    /\\\[[\s\S]*?\\\]/g,
    "Công thức toán."
  );

  clean = clean.replace(
    /\\\([\s\S]*?\\\)/g,
    "Công thức toán."
  );

  clean = clean.replace(
    /\$\$[\s\S]*?\$\$/g,
    "Công thức toán."
  );

  clean = clean.replace(
    /\$[^$\n]+\$/g,
    "Công thức toán."
  );

  clean = clean.replace(
    /https?:\/\/\S+/g,
    "đường dẫn liên kết"
  );

  clean = clean.replace(
    /!\[([^\]]*)\]\([^)]+\)/g,
    "Hình ảnh."
  );

  clean = clean.replace(
    /\[([^\]]+)\]\([^)]+\)/g,
    "$1"
  );

  clean = clean.replace(/^#{1,6}\s*/gm, "");
  clean = clean.replace(/^\s*[-*+]\s+/gm, "");
  clean = clean.replace(/^\s*\d+\.\s+/gm, "");

  clean = clean.replace(/[*_~#>|]/g, " ");
  clean = clean.replace(/\n{2,}/g, ". ");
  clean = clean.replace(/\s{2,}/g, " ");

  return clean.trim().slice(0, 5000);
}

function speakText(text) {
  const cleanText = cleanTextForSpeech(text);

  if (!cleanText) {
    toolStatus.textContent = "Không có nội dung để đọc.";
    return;
  }

  if (
    window.Cart3rTTS &&
    typeof window.Cart3rTTS.speak === "function"
  ) {
    try {
      window.Cart3rTTS.speak(cleanText);

      toolStatus.textContent =
        "🔊 CART3R đang đọc bằng giọng nói Android...";

    } catch (error) {
      console.error("CART3R Android TTS:", error);

      toolStatus.textContent =
        "Không thể khởi động giọng đọc Android.";
    }

    return;
  }

  if (!speechSupported) {
    toolStatus.textContent =
      "Trình duyệt không hỗ trợ đọc văn bản.";

    return;
  }

  speechSynthesis.cancel();

  const utterance =
    new SpeechSynthesisUtterance(cleanText);

  utterance.lang = "vi-VN";
  utterance.rate = 0.95;
  utterance.pitch = 1;
  utterance.volume = 1;

  loadSpeechVoices();

  const vietnameseVoice = speechVoices.find(voice =>
    voice.lang.toLowerCase().startsWith("vi")
  );

  if (vietnameseVoice) {
    utterance.voice = vietnameseVoice;
  }

  utterance.onstart = () => {
    toolStatus.textContent =
      "🔊 CART3R đang đọc câu trả lời...";
  };

  utterance.onend = () => {
    toolStatus.textContent =
      "Đã đọc xong câu trả lời.";
  };

  utterance.onerror = event => {
    if (
      event.error !== "canceled" &&
      event.error !== "interrupted"
    ) {
      toolStatus.textContent =
        "Không thể phát giọng nói trên thiết bị.";
    }
  };

  speechSynthesis.speak(utterance);
}

/* READ LAST ANSWER */

if (readLastButton) {
  readLastButton.disabled = true;

  readLastButton.addEventListener("click", () => {
    if (!latestAssistantText) {
      toolStatus.textContent =
        "Chưa có câu trả lời để đọc.";

      return;
    }

    speakText(latestAssistantText);
  });
}

/* AUTO SPEAK */

speakButton.addEventListener("click", () => {
  autoSpeak = !autoSpeak;

  speakButton.textContent = autoSpeak
    ? "🔁 TỰ ĐỌC: BẬT"
    : "🔁 TỰ ĐỌC: TẮT";

  if (autoSpeak) {
    toolStatus.textContent =
      "Đã bật tự động đọc câu trả lời.";

    if (latestAssistantText) {
      speakText(latestAssistantText);
    }

  } else {
    stopSpeech();

    toolStatus.textContent =
      "Đã tắt tự động đọc.";
  }
});

/* OWNER STATUS */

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

/* DASHBOARD */

function formatUptime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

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

    chatState.checked = data.settings.chatEnabled;

    if (document.activeElement !== systemPromptInput) {
      systemPromptInput.value =
        data.settings.systemPrompt;
    }

    messageCount.textContent =
      data.stats.totalMessages;

    replyCount.textContent =
      data.stats.successfulReplies;

    uptimeValue.textContent =
      formatUptime(data.stats.uptimeSeconds);

  } catch (error) {
    settingsMessage.textContent = error.message;
  }

  if (!dashboardTimer) {
    dashboardTimer = setInterval(
      loadDashboard,
      15000
    );
  }
}

/* SAVE SETTINGS */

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

saveSettingsButton.addEventListener(
  "click",
  saveSettings
);

/* OWNER LOGIN / LOGOUT */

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
      clearChat();

    } catch (error) {
      alert(error.message);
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

    clearChat();
    setOwnerStatus(true);

  } catch (error) {
    ownerError.textContent = error.message;
  }
});

/* SUGGESTIONS */

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    messageInput.value = button.dataset.prompt;
    chatForm.requestSubmit();
  });
});

/* RESTORE SAVED CHAT */

async function loadChatHistory() {
  try {
    const response = await fetch("/api/history", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store"
    });

    if (!response.ok) {
      if (response.status !== 503) {
        console.warn(
          "CART3R history could not be loaded:",
          response.status
        );
      }
      return;
    }

    const data = await response.json();

    if (!Array.isArray(data.messages)) return;

    const restored = data.messages
      .filter(item =>
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.content === "string"
      )
      .map(item => ({
        role: item.role,
        content: item.content
      }));

    if (!restored.length) return;

    messages = restored;
    latestAssistantText = "";

    chatMessages.replaceChildren();
    welcome.classList.add("hidden");

    for (const item of restored) {
      addMessage(item.role, item.content);

      if (item.role === "assistant") {
        latestAssistantText = item.content;
      }
    }

    if (readLastButton) {
      readLastButton.disabled = !latestAssistantText.trim();
    }

  } catch (error) {
    console.error("CART3R history load:", error);
  }
}

/* INIT */

setOwnerStatus(false);
checkOwner();
loadChatHistory();

if (readLastButton) {
  readLastButton.disabled = true;
}

loadLibraries().catch(error => {
  console.error("CART3R libraries:", error);
});
