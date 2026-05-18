const messagesEl = document.getElementById("messages");
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");

let isLoading = false;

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

function appendMessage(role, content, options = {}) {
  const { isError = false } = options;
  const row = document.createElement("div");
  row.className = `message ${role}`;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "user" ? "你" : "AI";

  const bubble = document.createElement("div");
  bubble.className = `bubble${isError ? " error" : ""}`;
  bubble.innerHTML = `<p>${escapeHtml(content)}</p>`;

  row.appendChild(avatar);
  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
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
  clearBtn.disabled = loading;
}

async function sendMessage(text) {
  setLoading(true);
  showTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
    });
    const data = await res.json();
    hideTyping();

    if (!res.ok) {
      appendMessage("assistant", data.error || "请求失败，请稍后重试。", { isError: true });
      return;
    }

    appendMessage("assistant", data.reply);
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

clearBtn.addEventListener("click", async () => {
  if (isLoading) return;
  if (!confirm("确定要清空当前对话吗？")) return;

  try {
    await fetch("/api/clear", { method: "POST" });
  } catch {
    /* ignore */
  }

  messagesEl.innerHTML = `
    <div class="message assistant welcome">
      <div class="avatar">AI</div>
      <div class="bubble">
        <p>对话已清空。有什么新问题吗？</p>
      </div>
    </div>
  `;
});

autoResizeTextarea();
