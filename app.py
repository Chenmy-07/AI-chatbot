import os
from typing import Any

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "dev-secret-change-in-production")

DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions"
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-v4-flash")

SYSTEM_PROMPT = (
    "你是一个友好、专业的 AI 助手。请用简洁清晰的中文回答用户问题。"
    "若涉及代码，请给出可运行的示例并简要说明。"
)


def get_messages() -> list[dict[str, str]]:
    if "messages" not in session:
        session["messages"] = [{"role": "system", "content": SYSTEM_PROMPT}]
    return session["messages"]


def call_deepseek(messages: list[dict[str, str]]) -> str:
    if not DEEPSEEK_API_KEY:
        raise ValueError("未配置 DEEPSEEK_API_KEY，请在 .env 文件中设置")

    payload: dict[str, Any] = {
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "stream": False,
        "temperature": 0.7,
        "max_tokens": 4096,
    }

    response = requests.post(
        DEEPSEEK_API_URL,
        headers={
            "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=120,
    )
    response.raise_for_status()
    data = response.json()

    choices = data.get("choices") or []
    if not choices:
        raise ValueError("API 返回为空")

    message = choices[0].get("message") or {}
    content = message.get("content", "").strip()
    if not content:
        raise ValueError("API 未返回有效内容")
    return content


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/chat", methods=["POST"])
def chat():
    body = request.get_json(silent=True) or {}
    user_message = (body.get("message") or "").strip()
    if not user_message:
        return jsonify({"error": "消息不能为空"}), 400

    messages = get_messages()
    messages.append({"role": "user", "content": user_message})

    try:
        reply = call_deepseek(messages)
    except requests.HTTPError as exc:
        detail = ""
        try:
            detail = exc.response.json().get("error", {}).get("message", "")
        except Exception:
            detail = exc.response.text if exc.response else ""
        return jsonify({"error": detail or f"API 请求失败: {exc}"}), 502
    except requests.RequestException as exc:
        return jsonify({"error": f"网络错误: {exc}"}), 502
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 500

    messages.append({"role": "assistant", "content": reply})
    session.modified = True
    return jsonify({"reply": reply})


@app.route("/api/clear", methods=["POST"])
def clear_chat():
    session.pop("messages", None)
    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=5000)
