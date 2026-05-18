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
const sidebarCloseBtn = document.getElementById("sidebarCloseBtn");
const sidebarOverlay = document.getElementById("sidebarOverlay");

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
  userInput.style.height = `${Math.min(userInput.scrollHeight, 200)}px`;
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

function openSidebar() {
  sidebar.classList.add("open");
  if (sidebarOverlay) {
    sidebarOverlay.classList.add("visible");
    sidebarOverlay.setAttribute("aria-hidden", "false");
  }
}

function closeSidebar() {
  sidebar.classList.remove("open");
  if (sidebarOverlay) {
    sidebarOverlay.classList.remove("visible");
    sidebarOverlay.setAttribute("aria-hidden", "true");
  }
}

function clearChatEmpty() {
  var empty = messagesEl.querySelector(".chat-empty");
  if (empty) empty.remove();
}

function showWelcome() {
  messagesEl.innerHTML = "";
  var wrap = document.createElement("div");
  wrap.className = "chat-empty";
  var heading = document.createElement("h2");
  heading.textContent = "今天有什么可以帮你的？";
  wrap.appendChild(heading);
  messagesEl.appendChild(wrap);
}

function updateSendButton() {
  var hasText = userInput.value.trim().length > 0;
  sendBtn.disabled = isLoading || !hasText;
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
  clearChatEmpty();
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

/**
 * 创建流式输出的 AI 气泡（初始为空，通过 setText 逐字更新）
 * @returns {{ row: HTMLElement, paragraph: HTMLElement, setText: function(string): void, finish: function(): void }}
 */
function createStreamingBubble() {
  clearChatEmpty();
  hideTyping();

  var row = document.createElement("div");
  row.className = "message assistant streaming";

  var avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = "AI";

  var bubble = document.createElement("div");
  bubble.className = "bubble";

  var paragraph = document.createElement("p");
  paragraph.textContent = "";
  bubble.appendChild(paragraph);

  row.appendChild(avatar);
  row.appendChild(bubble);
  messagesEl.appendChild(row);

  requestAnimationFrame(scrollToBottom);

  function setText(text) {
    paragraph.textContent = text == null ? "" : String(text);
    requestAnimationFrame(scrollToBottom);
  }

  function finish() {
    row.classList.remove("streaming");
  }

  return {
    row: row,
    paragraph: paragraph,
    setText: setText,
    finish: finish,
  };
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
  userInput.disabled = loading;
  newChatBtn.disabled = loading;
  deleteChatBtn.disabled = loading || !currentConversationId;
  updateSendButton();
}

function updateTitle(title) {
  chatTitle.textContent = title || "新对话";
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
  closeSidebar();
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
  closeSidebar();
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

function applyConversationMeta(data) {
  if (data.conversation_id != null) {
    currentConversationId = data.conversation_id;
    setStoredConversationId(currentConversationId);
  }
  if (data.conversation && data.conversation.title) {
    updateTitle(data.conversation.title);
  }
}

function parseSseBuffer(buffer, onEvent) {
  var lines = buffer.split("\n");
  var remaining = lines.pop() || "";
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (line.indexOf("data: ") !== 0) continue;
    try {
      onEvent(JSON.parse(line.slice(6)));
    } catch (err) {
      /* 忽略无法解析的行 */
    }
  }
  return remaining;
}

async function sendMessage(text) {
  setLoading(true);
  showTyping();

  var streamBubble = null;
  var fullText = "";
  var gotStreamError = false;
  var streamCompleted = false;
  var reader = null;

  try {
    var res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        conversation_id: currentConversationId,
        stream: true,
      }),
    });

    var contentType = res.headers.get("content-type") || "";

    if (!res.ok) {
      hideTyping();
      var errBody = {};
      try {
        errBody = await res.json();
      } catch (parseErr) {
        /* ignore */
      }
      appendMessage("assistant", errBody.error || "请求失败，请稍后重试。", { isError: true });
      return;
    }

    // 非流式响应时回退为一次性 JSON
    if (!contentType.includes("text/event-stream") || !res.body) {
      hideTyping();
      var jsonData = await res.json();
      applyConversationMeta(jsonData);
      if (jsonData.reply) {
        appendMessage("assistant", jsonData.reply);
      }
      fetchConversations().catch(function () {});
      return;
    }

    reader = res.body.getReader();
    var decoder = new TextDecoder();
    var buffer = "";

    function handlePayload(payload) {
      if (payload.error) {
        gotStreamError = true;
        hideTyping();
        if (streamBubble) {
          streamBubble.row.remove();
          streamBubble = null;
        }
        appendMessage("assistant", payload.error, { isError: true });
        return;
      }
      if (payload.content) {
        if (!streamBubble) {
          streamBubble = createStreamingBubble();
        }
        fullText += payload.content;
        streamBubble.setText(fullText);
      }
      if (payload.done) {
        streamCompleted = true;
        hideTyping();
        if (streamBubble) {
          if (payload.reply) {
            streamBubble.setText(payload.reply);
          }
          streamBubble.finish();
          streamBubble = null;
        } else if (payload.reply) {
          appendMessage("assistant", payload.reply);
        }
        applyConversationMeta(payload);
      }
    }

    while (!gotStreamError && !streamCompleted) {
      var readResult = await reader.read();
      if (readResult.done) {
        buffer += decoder.decode();
        parseSseBuffer(buffer + "\n", handlePayload);
        break;
      }
      buffer += decoder.decode(readResult.value, { stream: true });
      buffer = parseSseBuffer(buffer, handlePayload);
    }

    if (!gotStreamError) {
      hideTyping();
      if (streamBubble) {
        streamBubble.finish();
      }
      fetchConversations().catch(function () {});
    }
  } catch (err) {
    hideTyping();
    if (streamBubble) {
      streamBubble.row.remove();
    }
    if (!gotStreamError) {
      appendMessage("assistant", "网络异常，请检查连接后重试。", { isError: true });
    }
  } finally {
    if (reader) {
      try {
        await reader.cancel();
      } catch (cancelErr) {
        /* ignore */
      }
    }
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

userInput.addEventListener("input", function () {
  autoResizeTextarea();
  updateSendButton();
});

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

sidebarToggle.addEventListener("click", openSidebar);
if (sidebarCloseBtn) {
  sidebarCloseBtn.addEventListener("click", closeSidebar);
}
if (sidebarOverlay) {
  sidebarOverlay.addEventListener("click", closeSidebar);
}

initApp();
autoResizeTextarea();
updateSendButton();

