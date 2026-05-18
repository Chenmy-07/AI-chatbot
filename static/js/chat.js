const messagesEl = document.getElementById("messages");
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const newChatBtn = document.getElementById("newChatBtn");
const deleteChatBtn = document.getElementById("deleteChatBtn");
const historyList = document.getElementById("historyList");
const historyEmpty = document.getElementById("historyEmpty");
const chatTitle = document.getElementById("chatTitle");
const sidebar = document.getElementById("sidebar");
const sidebarToggle = document.getElementById("sidebarToggle");

const STORAGE_KEY = "currentConversationId";

let isLoading = false;
let currentConversationId = null;
let conversations = [];

function getStoredConversationId() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? null : id;
}

function setStoredConversationId(id) {
  if (id == null) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, String(id));
  }
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function autoResizeTextarea() {
  userInput.style.height = "auto";
  userInput.style.height = `${Math.min(userInput.scrollHeight, 160)}px`;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function formatTime(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
}

function showWelcome() {
  messagesEl.innerHTML = `
    <div class="message assistant welcome">
      <div class="avatar">AI</div>
      <div class="bubble">
        <p>你好！我是你的 AI 助手，有什么可以帮你的吗？</p>
      </div>
    </div>
  `;
}

function renderMessages(messages) {
  messagesEl.innerHTML = "";
  if (!messages.length) {
    showWelcome();
    return;
  }
  for (const msg of messages) {
    appendMessage(msg.role, msg.content, { skipScroll: true });
  }
  scrollToBottom();
}

function appendMessage(role, content, options) {
  options = options || {};
  var isError = Boolean(options.isError);
  var skipScroll = Boolean(options.skipScroll);
  var text = content == null ? "" : String(content);
  var normalizedRole = role === "user" ? "user" : "assistant";

  var row = document.createElement("div");
  row.className = "message " + normalizedRole;

  var avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = normalizedRole === "user" ? "你" : "AI";

  var bubble = document.createElement("div");
  bubble.className = "bubble";
  if (isError) {
    bubble.classList.add("error");
  }

  var paragraph = document.createElement("p");
  paragraph.textContent = text;
  bubble.appendChild(paragraph);

  row.appendChild(avatar);
  row.appendChild(bubble);
  messagesEl.appendChild(row);

  if (!skipScroll) {
    requestAnimationFrame(scrollToBottom);
  }

  return row;
}

function showTyping() {
  const row = document.createElement("div");
  row.className = "message assistant typing";
  row.id = "typingIndicator";
  row.innerHTML = `
    <div class="avatar">AI</div>
    <div class="bubble">
      <span></span><span></span><span></span>
    </div>
  `;
  messagesEl.appendChild(row);
  scrollToBottom();
}

function hideTyping() {
  document.getElementById("typingIndicator")?.remove();
}

function setLoading(loading) {
  isLoading = loading;
  sendBtn.disabled = loading;
  userInput.disabled = loading;
  newChatBtn.disabled = loading;
  deleteChatBtn.disabled = loading || !currentConversationId;
}

function updateTitle(title) {
  chatTitle.textContent = title || "AI 聊天助手";
}

function renderHistoryList() {
  historyList.innerHTML = "";
  historyEmpty.classList.toggle("hidden", conversations.length > 0);

  for (const conv of conversations) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "history-item";
    item.dataset.id = conv.id;
    if (conv.id === currentConversationId) {
      item.classList.add("active");
    }
    item.setAttribute("role", "listitem");
    item.innerHTML = `
      <span class="history-title">${escapeHtml(conv.title)}</span>
      <span class="history-time">${formatTime(conv.updated_at)}</span>
    `;
    item.addEventListener("click", () => switchConversation(conv.id));
    historyList.appendChild(item);
  }
}

async function fetchConversations() {
  const res = await fetch("/api/conversations");
  const data = await res.json();
  conversations = data.conversations || [];
  renderHistoryList();
  return conversations;
}

async function createConversation() {
  const res = await fetch("/api/conversations", { method: "POST" });
  const data = await res.json();
  return data.conversation;
}

async function loadConversation(id) {
  const res = await fetch(`/api/conversations/${id}`);
  if (!res.ok) {
    setStoredConversationId(null);
    return null;
  }
  const data = await res.json();
  return data;
}

async function switchConversation(id) {
  if (isLoading || id === currentConversationId) return;

  const data = await loadConversation(id);
  if (!data) return;

  currentConversationId = id;
  setStoredConversationId(id);
  updateTitle(data.conversation.title);
  renderMessages(data.messages);
  await fetchConversations();
  sidebar.classList.remove("open");
}

async function startNewChat() {
  if (isLoading) return;
  const conv = await createConversation();
  currentConversationId = conv.id;
  setStoredConversationId(conv.id);
  updateTitle(conv.title);
  showWelcome();
  await fetchConversations();
  userInput.focus();
  sidebar.classList.remove("open");
}

async function initApp() {
  await fetchConversations();

  const storedId = getStoredConversationId();
  if (storedId && conversations.some((c) => c.id === storedId)) {
    const data = await loadConversation(storedId);
    if (data) {
      currentConversationId = storedId;
      updateTitle(data.conversation.title);
      renderMessages(data.messages);
      renderHistoryList();
      return;
    }
  }

  if (conversations.length > 0) {
    await switchConversation(conversations[0].id);
    return;
  }

  await startNewChat();
}

async function sendMessage(text) {
  setLoading(true);
  showTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        conversation_id: currentConversationId,
      }),
    });
    const data = await res.json();
    hideTyping();

    if (!res.ok) {
      appendMessage("assistant", data.error || "请求失败，请稍后重试。", { isError: true });
      return;
    }

    if (data.conversation_id && data.conversation_id !== currentConversationId) {
      currentConversationId = data.conversation_id;
      setStoredConversationId(currentConversationId);
    }
    if (data.conversation?.title) {
      updateTitle(data.conversation.title);
    }

    appendMessage("assistant", data.reply);
    await fetchConversations();
  } catch {
    hideTyping();
    appendMessage("assistant", "网络异常，请检查连接后重试。", { isError: true });
  } finally {
    setLoading(false);
  }
}

chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = userInput.value.trim();
  if (!text || isLoading) return;

  appendMessage("user", text);
  userInput.value = "";
  autoResizeTextarea();
  await sendMessage(text);
});

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

userInput.addEventListener("input", autoResizeTextarea);

newChatBtn.addEventListener("click", startNewChat);

deleteChatBtn.addEventListener("click", async () => {
  if (isLoading || !currentConversationId) return;
  if (!confirm("确定删除这条对话记录吗？此操作不可恢复。")) return;

  try {
    const res = await fetch(`/api/conversations/${currentConversationId}`, {
      method: "DELETE",
    });
    if (!res.ok) return;

    currentConversationId = null;
    setStoredConversationId(null);
    await fetchConversations();

    if (conversations.length > 0) {
      await switchConversation(conversations[0].id);
    } else {
      await startNewChat();
    }
  } catch {
    /* ignore */
  }
});

sidebarToggle.addEventListener("click", () => {
  sidebar.classList.toggle("open");
});

initApp();
autoResizeTextarea();

