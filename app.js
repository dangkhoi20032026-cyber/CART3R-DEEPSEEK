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

const ownerConversationList = $("#ownerConversationList");
const ownerConversationMessages = $("#ownerConversationMessages");
const ownerHistoryStatus = $("#ownerHistoryStatus");
const refreshOwnerHistoryButton = $("#refreshOwnerHistoryButton");

let selectedOwnerConversationId = null;

/* CAMERA + GALLERY ELEMENTS */

const cameraButton = $("#cameraButton");
const cameraModal = $("#cameraModal");
const cameraVideo = $("#cameraVideo");
const captureButton = $("#captureButton");
const closeCameraButton = $("#closeCameraButton");
const cancelCameraButton = $("#cancelCameraButton");
const cameraStatus = $("#cameraStatus");

const galleryInput = $("#galleryInput");
const galleryButton = $("#galleryButton");
const imagePreview = $("#imagePreview");
const previewImage = $("#previewImage");
const removeImageButton = $("#removeImageButton");

const recordButton = $("#recordButton");
const speakButton = $("#speakButton");
const readLastButton = $("#readLastButton");
const toolStatus = $("#toolStatus");

let ownerAuthenticated = false;
let messages = [];
let sending = false;
let dashboardTimer = null;
let librariesReady = null;
let libraryLoaders = new Map();

let selectedImage = null;
let cameraStream = null;

let mediaRecorder = null;
let audioChunks = [];
let recording = false;

let autoSpeak = false;
let latestAssistantText = "";
let voicesReadyPromise = null;

/* LIBRARIES */

function loadScript(src) {
  if (libraryLoaders.has(src)) return libraryLoaders.get(src);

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
  const pattern = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$[^$\n]+\$/g;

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
      : formula.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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

    const restoredHTML = restoreMath(markdownHTML, protectedResult.formulas);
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
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option"]
    });
  } catch (error) {
    console.error("CART3R renderer:", error);
    element.textContent = source;
  }
}

/* ROLE */

function resetLastAnswer() {
  latestAssistantText = "";
  readLastButton.disabled = true;
  readLastButton.classList.add("read-disabled");
}

function setOwnerStatus(authenticated) {
  ownerAuthenticated = authenticated;

  roleBadge.textContent = authenticated ? "OWNER" : "USER";
  roleBadge.classList.toggle("owner", authenticated);
  ownerButton.textContent = authenticated ? "OWNER LOGOUT" : "OWNER LOGIN";

  ownerPanel.classList.toggle("hidden", !authenticated);
  document.body.classList.toggle("owner-mode", authenticated);
  document.body.classList.toggle("user-mode", !authenticated);

  const title = welcome.querySelector("h1");
  const description = welcome.querySelector("p");

  if (title) title.innerHTML = authenticated
    ? "CART3R<span>.JAILBREAK</span>"
    : "CART3R<span>.AI</span>";

  if (description) description.textContent = authenticated
    ? "OWNER MODE • ADVANCED AI SYSTEM"
    : "Your personal AI assistant";

  if (authenticated) {
    loadDashboard();
    loadOwnerConversations();
  } else {
    if (dashboardTimer) {
      clearInterval(dashboardTimer);
      dashboardTimer = null;
    }

    selectedOwnerConversationId = null;

    if (ownerConversationList) {
      ownerConversationList.replaceChildren();
      ownerConversationList.textContent = "Đăng nhập OWNER để xem lịch sử.";
    }

    if (ownerConversationMessages) {
      ownerConversationMessages.replaceChildren();
      ownerConversationMessages.textContent = "Chọn hội thoại để xem nội dung.";
    }

    if (ownerHistoryStatus) {
      ownerHistoryStatus.textContent = "Chưa đăng nhập OWNER.";
    }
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

/* IMAGE: CAMERA + GALLERY */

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
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");

  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);

  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL("image/jpeg", 0.82);
}

async function handleImageSelection(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    toolStatus.textContent = "Đang xử lý ảnh...";

    selectedImage = await compressImage(file);

    previewImage.src = selectedImage;
    imagePreview.classList.remove("hidden");

    toolStatus.textContent = "Đã chọn ảnh. Nhập câu hỏi rồi nhấn GỬI.";
    messageInput.required = false;

  } catch (error) {
    toolStatus.textContent = error.message;
    selectedImage = null;
  }
}

/* STOP CAMERA */

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  if (cameraVideo) {
    cameraVideo.srcObject = null;
  }

  if (cameraModal) {
    cameraModal.classList.add("hidden");
  }
}

/* OPEN LIVE CAMERA */

async function openCamera() {
  if (!cameraModal || !cameraVideo || !captureButton) {
    toolStatus.textContent =
      "Thiếu giao diện camera trong index.html. Hãy thêm cameraModal và cameraVideo.";
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    toolStatus.textContent =
      "Camera không được hỗ trợ. Hãy mở CART3R bằng Chrome qua HTTPS.";
    return;
  }

  try {
    cameraButton.disabled = true;
    toolStatus.textContent = "Đang khởi động camera...";
    cameraStatus.textContent = "Đang kết nối camera...";

    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });

    cameraVideo.srcObject = cameraStream;
    cameraModal.classList.remove("hidden");

    await cameraVideo.play();

    cameraStatus.textContent =
      "Camera đã sẵn sàng. Nhấn CHỤP ẢNH.";

  } catch (error) {
    console.error("CART3R camera:", error);

    stopCamera();

    if (error.name === "NotAllowedError" ||
        error.name === "PermissionDeniedError") {
      toolStatus.textContent =
        "Bạn chưa cấp quyền camera cho trình duyệt. Hãy cấp quyền Camera trong cài đặt Chrome.";
    } else if (error.name === "NotFoundError") {
      toolStatus.textContent =
        "Không tìm thấy camera trên thiết bị.";
    } else {
      toolStatus.textContent =
        "Không mở được camera. Hãy kiểm tra quyền camera và thử lại.";
    }

  } finally {
    cameraButton.disabled = false;
  }
}

cameraButton.addEventListener("click", openCamera);

/* CAPTURE PHOTO */

captureButton?.addEventListener("click", () => {
  if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
    cameraStatus.textContent = "Camera chưa sẵn sàng.";
    return;
  }

  try {
    const canvas = document.createElement("canvas");

    canvas.width = cameraVideo.videoWidth;
    canvas.height = cameraVideo.videoHeight;

    const context = canvas.getContext("2d");

    context.drawImage(
      cameraVideo,
      0,
      0,
      canvas.width,
      canvas.height
    );

    selectedImage = canvas.toDataURL("image/jpeg", 0.82);

    previewImage.src = selectedImage;
    imagePreview.classList.remove("hidden");

    messageInput.required = false;

    stopCamera();

    toolStatus.textContent =
      "Đã chụp ảnh. Nhập câu hỏi rồi nhấn GỬI.";

  } catch (error) {
    console.error("CART3R capture:", error);
    cameraStatus.textContent = "Không thể chụp ảnh.";
  }
});

/* CLOSE CAMERA */

closeCameraButton?.addEventListener("click", stopCamera);
cancelCameraButton?.addEventListener("click", stopCamera);

cameraModal?.addEventListener("click", event => {
  if (event.target === cameraModal) {
    stopCamera();
  }
});

/* GALLERY BUTTON */

galleryButton.addEventListener("click", () => {
  galleryInput.click();
});

galleryInput.addEventListener("change", handleImageSelection);

/* CLEAR IMAGE */

function clearSelectedImage() {
  selectedImage = null;

  galleryInput.value = "";

  previewImage.removeAttribute("src");
  imagePreview.classList.add("hidden");

  messageInput.required = true;
}

removeImageButton.addEventListener("click", clearSelectedImage);

/* SEND CHAT */

async function sendMessage(text, imageData = null) {
  if (sending || (!text.trim() && !imageData)) return;

  sending = true;
  sendButton.disabled = true;
  cameraButton.disabled = true;
  galleryButton.disabled = true;

  const cleanText = text.trim() || "Hãy đọc nội dung trong ảnh và giải thích chi tiết.";
  const imageForDisplay = imageData;

  messages.push({ role: "user", content: cleanText });
  addMessage("user", cleanText, imageForDisplay);

  const loading = addMessage("assistant", "CART3R đang phân tích...");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        image: imageData
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không thể gửi tin nhắn.");
    }

    const replyText = String(data.reply ?? "");
    messages.push({ role: "assistant", content: replyText });

    latestAssistantText = replyText;
    readLastButton.disabled = !replyText.trim();
    readLastButton.classList.toggle("read-disabled", !replyText.trim());

    loading.classList.toggle(
      "owner-reply",
      data.role === "OWNER" && ownerAuthenticated
    );

    await renderAssistantMessage(loading, replyText);

    if (autoSpeak && replyText.trim()) {
      speakText(replyText);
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

    if (ownerAuthenticated) loadDashboard();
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

/* AUDIO RECORDING */

function getSupportedAudioType() {
  if (!window.MediaRecorder) return "";

  const types = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4"
  ];

  return types.find(type => MediaRecorder.isTypeSupported(type)) || "";
}

recordButton.addEventListener("click", async () => {
  if (recording) {
    mediaRecorder.stop();
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toolStatus.textContent = "Trình duyệt này không hỗ trợ ghi âm. Hãy dùng Chrome.";
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
        toolStatus.textContent = "Bản ghi quá lớn. Hãy ghi âm ngắn hơn.";
        return;
      }

      await transcribeAudio(blob);
    };

    mediaRecorder.start();
    recordButton.classList.add("recording");
    recordButton.textContent = "⏹ DỪNG";
    toolStatus.textContent = "Đang ghi âm... Nhấn DỪNG khi nói xong.";

  } catch (error) {
    toolStatus.textContent = "Không mở được micro. Hãy cấp quyền micro cho trình duyệt.";
  }
});

async function transcribeAudio(blob) {
  toolStatus.textContent = "Đang chuyển giọng nói thành văn bản...";
  recordButton.disabled = true;

  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Không đọc được bản ghi."));
      reader.readAsDataURL(blob);
    });

    const response = await fetch("/api/transcribe", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audio: dataUrl })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không nhận dạng được giọng nói.");
    }

    messageInput.value = data.text.trim();
    messageInput.focus();
    toolStatus.textContent = "Đã nhận dạng giọng nói. Kiểm tra câu chữ rồi nhấn GỬI.";

  } catch (error) {
    toolStatus.textContent = error.message;

  } finally {
    recordButton.disabled = false;
  }
}

/* TEXT TO SPEECH */

function waitForVoices() {
  if (!("speechSynthesis" in window)) {
    return Promise.reject(new Error("Thiết bị không hỗ trợ đọc văn bản."));
  }

  const currentVoices = window.speechSynthesis.getVoices();
  if (currentVoices.length) return Promise.resolve(currentVoices);

  if (voicesReadyPromise) return voicesReadyPromise;

  voicesReadyPromise = new Promise(resolve => {
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      window.speechSynthesis.removeEventListener("voiceschanged", finish);
      resolve(window.speechSynthesis.getVoices());
    };

    window.speechSynthesis.addEventListener("voiceschanged", finish);
    setTimeout(finish, 1200);
  });

  return voicesReadyPromise;
}

function makeSpeechText(source) {
  let text = String(source ?? "");

  text = text.replace(/```[\s\S]*?```/g, " Có một đoạn mã lập trình. ");
  text = text.replace(/`([^`]+)`/g, "$1");
  text = text.replace(/\$\$[\s\S]*?\$\$/g, " Công thức toán học. ");
  text = text.replace(/\\\[[\s\S]*?\\\]/g, " Công thức toán học. ");
  text = text.replace(/\\\([\s\S]*?\\\)/g, " Công thức toán học. ");
  text = text.replace(/(?<!\\)\$[^$\n]+\$/g, " công thức toán học ");
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  text = text.replace(/https?:\/\/\S+/g, " liên kết ");
  text = text.replace(/^#{1,6}\s*/gm, "");
  text = text.replace(/^\s*[-*+]\s+/gm, "");
  text = text.replace(/^\s*\d+[.)]\s+/gm, "");
  text = text.replace(/[>*_~#]/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  return text.slice(0, 5000);
}

async function speakText(source) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    toolStatus.textContent = "Thiết bị không hỗ trợ đọc văn bản.";
    return;
  }

  const cleanText = makeSpeechText(source);

  if (!cleanText) {
    toolStatus.textContent = "Không có nội dung để đọc.";
    return;
  }

  try {
    window.speechSynthesis.cancel();

    const voices = await waitForVoices();
    const utterance = new SpeechSynthesisUtterance(cleanText);

    utterance.lang = "vi-VN";
    utterance.rate = 0.92;
    utterance.pitch = 1;
    utterance.volume = 1;

    const vietnameseVoice = voices.find(voice =>
      voice.lang && voice.lang.toLowerCase().replace("_", "-").startsWith("vi")
    );

    if (vietnameseVoice) {
      utterance.voice = vietnameseVoice;
    }

    utterance.onstart = () => {
      toolStatus.textContent = vietnameseVoice
        ? `Đang đọc bằng giọng ${vietnameseVoice.name}...`
        : "Đang đọc. Nếu giọng không phải tiếng Việt, hãy cài giọng tiếng Việt trên Android.";
    };

    utterance.onend = () => {
      toolStatus.textContent = "Đã đọc xong câu trả lời.";
    };

    utterance.onerror = event => {
      if (event.error !== "canceled" && event.error !== "interrupted") {
        toolStatus.textContent = "Không phát được giọng đọc. Hãy kiểm tra cài đặt chuyển văn bản thành giọng nói.";
      }
    };

    window.speechSynthesis.speak(utterance);

  } catch (error) {
    console.error("CART3R speech:", error);
    toolStatus.textContent = error.message || "Không thể khởi động giọng đọc.";
  }
}

speakButton.addEventListener("click", () => {
  autoSpeak = !autoSpeak;
  speakButton.textContent = autoSpeak ? "🔁 TỰ ĐỌC: BẬT" : "🔁 TỰ ĐỌC: TẮT";

  if (autoSpeak) {
    toolStatus.textContent = "Đã bật tự động đọc câu trả lời mới.";
    if (latestAssistantText) speakText(latestAssistantText);
  } else {
    window.speechSynthesis?.cancel();
    toolStatus.textContent = "Đã tắt tự động đọc.";
  }
});

readLastButton.addEventListener("click", () => {
  if (!latestAssistantText.trim()) {
    toolStatus.textContent = "Chưa có câu trả lời để đọc.";
    return;
  }

  speakText(latestAssistantText);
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
    const response = await fetch("/api/owner/dashboard", {
      credentials: "same-origin"
    });

    if (response.status === 401) {
      setOwnerStatus(false);
      return;
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không tải được bảng điều khiển.");
    }

    chatState.checked = data.settings.chatEnabled;

    if (document.activeElement !== systemPromptInput) {
      systemPromptInput.value = data.settings.systemPrompt;
    }

    messageCount.textContent = data.stats.totalMessages;
    replyCount.textContent = data.stats.successfulReplies;
    uptimeValue.textContent = formatUptime(data.stats.uptimeSeconds);

  } catch (error) {
    settingsMessage.textContent = error.message;
  }

  if (!dashboardTimer) {
    dashboardTimer = setInterval(loadDashboard, 15000);
  }
}

/* OWNER CHAT HISTORY */

function formatOwnerHistoryDate(value) {
  if (!value) return "Không rõ thời gian";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Không rõ thời gian"
    : date.toLocaleString("vi-VN");
}

async function loadOwnerConversations() {
  if (!ownerAuthenticated || !ownerConversationList) return;

  if (ownerHistoryStatus) {
    ownerHistoryStatus.textContent = "Đang tải danh sách hội thoại...";
  }

  if (refreshOwnerHistoryButton) {
    refreshOwnerHistoryButton.disabled = true;
  }

  try {
    const response = await fetch("/api/owner/conversations", {
      credentials: "same-origin",
      cache: "no-store"
    });

    const data = await response.json();

    if (response.status === 401) {
      setOwnerStatus(false);
      return;
    }

    if (!response.ok || !data.ok) {
      throw new Error(data.error || "Không tải được lịch sử.");
    }

    const conversations = Array.isArray(data.conversations)
      ? data.conversations
      : [];

    ownerConversationList.replaceChildren();

    if (!conversations.length) {
      ownerConversationList.textContent = "Chưa có hội thoại được lưu.";

      if (ownerConversationMessages) {
        ownerConversationMessages.textContent = "Chưa có tin nhắn.";
      }

      if (ownerHistoryStatus) {
        ownerHistoryStatus.textContent = "Không tìm thấy lịch sử.";
      }

      selectedOwnerConversationId = null;
      return;
    }

    for (const conversation of conversations) {
      const button = document.createElement("button");

      button.type = "button";
      button.className = "owner-conversation-item";
      button.dataset.conversationId = conversation.conversationId;

      const preview = document.createElement("strong");
      preview.textContent = conversation.preview || "(Không có nội dung)";

      const meta = document.createElement("small");
      meta.textContent =
        formatOwnerHistoryDate(conversation.lastMessageAt) +
        " • " +
        Number(conversation.messageCount || 0) +
        " tin nhắn";

      button.append(preview, meta);

      button.addEventListener("click", () => {
        selectedOwnerConversationId = conversation.conversationId;

        ownerConversationList.querySelectorAll("button").forEach(item => {
          item.classList.toggle("active", item === button);
        });

        loadOwnerConversation(conversation.conversationId);
      });

      ownerConversationList.appendChild(button);
    }

    const selected = conversations.find(item =>
      item.conversationId === selectedOwnerConversationId
    ) || conversations[0];

    selectedOwnerConversationId = selected.conversationId;

    ownerConversationList.querySelectorAll("button").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.conversationId === selectedOwnerConversationId
      );
    });

    await loadOwnerConversation(selectedOwnerConversationId);

    if (ownerHistoryStatus) {
      ownerHistoryStatus.textContent =
        "Có " + conversations.length + " cuộc hội thoại.";

      if (data.limited) {
        ownerHistoryStatus.textContent +=
          " Danh sách hiện quét tối đa 1.000 tin nhắn gần nhất.";
      }
    }

  } catch (error) {
    if (ownerHistoryStatus) {
      ownerHistoryStatus.textContent = error.message;
    }

  } finally {
    if (refreshOwnerHistoryButton) {
      refreshOwnerHistoryButton.disabled = false;
    }
  }
}

async function loadOwnerConversation(id) {
  if (!ownerAuthenticated || !id || !ownerConversationMessages) return;

  ownerConversationMessages.textContent = "Đang tải tin nhắn...";

  try {
    const response = await fetch(
      "/api/owner/conversations/" + encodeURIComponent(id),
      {
        credentials: "same-origin",
        cache: "no-store"
      }
    );

    const data = await response.json();

    if (response.status === 401) {
      setOwnerStatus(false);
      return;
    }

    if (!response.ok || !data.ok) {
      throw new Error(data.error || "Không tải được nội dung hội thoại.");
    }

    ownerConversationMessages.replaceChildren();

    const historyMessages = Array.isArray(data.messages)
      ? data.messages
      : [];

    if (!historyMessages.length) {
      ownerConversationMessages.textContent = "Hội thoại chưa có tin nhắn.";
      return;
    }

    for (const message of historyMessages) {
      const item = document.createElement("article");

      const role = String(message.role || "").toLowerCase();

      item.className =
        "owner-history-message " +
        (role === "user" ? "user" : "assistant");

      const heading = document.createElement("strong");
      heading.textContent = role === "user" ? "USER" : "CART3R";

      const time = document.createElement("small");
      time.textContent = formatOwnerHistoryDate(message.created_at);

      const content = document.createElement("p");
      content.textContent = String(message.content || "");

      item.append(heading, time, content);

      ownerConversationMessages.appendChild(item);
    }

  } catch (error) {
    ownerConversationMessages.textContent = error.message;
  }
}

if (refreshOwnerHistoryButton) {
  refreshOwnerHistoryButton.addEventListener(
    "click",
    loadOwnerConversations
  );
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatEnabled: chatState.checked,
        systemPrompt: systemPromptInput.value
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không thể lưu cài đặt.");
    }

    settingsMessage.textContent = "Đã lưu cài đặt thành công.";

    await loadDashboard();

  } catch (error) {
    settingsMessage.textContent = error.message;

  } finally {
    saveSettingsButton.disabled = false;
  }
}

saveSettingsButton.addEventListener("click", saveSettings);

/* OWNER LOGIN / LOGOUT */

function clearChat() {
  messages = [];
  chatMessages.replaceChildren();
  welcome.classList.remove("hidden");
  resetLastAnswer();
  window.speechSynthesis?.cancel();
}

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
    const response = await fetch("/api/owner/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: ownerPassword.value
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Đăng nhập thất bại.");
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

/* INIT */

setOwnerStatus(false);
checkOwner();

loadLibraries().catch(error => {
  console.error("CART3R libraries:", error);
});
