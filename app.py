import json
import os
from collections.abc import Generator
from typing import Any

import requests
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, render_template, request, stream_with_context

from database import (
    add_message,
    create_conversation,
    delete_conversation,
    ensure_system_message,
    get_conversation,
    get_messages,
    init_db,
    list_conversations,
    update_title,
)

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

init_db()


def _deepseek_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
        "Content-Type": "application/json",
    }


def _deepseek_payload(messages: list[dict[str, str]], *, stream: bool) -> dict[str, Any]:
    return {
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "stream": stream,
        "temperature": 0.7,
        "max_tokens": 4096,
    }


def _ensure_api_key() -> None:
    if not DEEPSEEK_API_KEY:
        raise ValueError("未配置 DEEPSEEK_API_KEY，请在 .env 文件中设置")


def call_deepseek(messages: list[dict[str, str]]) -> str:
    _ensure_api_key()

    response = requests.post(
        DEEPSEEK_API_URL,
        headers=_deepseek_headers(),
        json=_deepseek_payload(messages, stream=False),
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


def stream_deepseek(messages: list[dict[str, str]]) -> Generator[str, None, None]:
    _ensure_api_key()

    with requests.post(
        DEEPSEEK_API_URL,
        headers=_deepseek_headers(),
        json=_deepseek_payload(messages, stream=True),
        timeout=120,
        stream=True,
    ) as response:
        response.raise_for_status()
        for line in response.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data: "):
                continue
            payload = line[6:].strip()
            if payload == "[DONE]":
                break
            try:
                chunk = json.loads(payload)
            except json.JSONDecodeError:
                continue
            choices = chunk.get("choices") or []
            if not choices:
                continue
            delta = choices[0].get("delta") or {}
            content = delta.get("content")
            if content:
                yield content


def _sse_event(data: dict[str, Any]) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


def _parse_conversation_id(body: dict) -> int | None:
    raw = body.get("conversation_id")
    if raw is None:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _title_from_message(text: str) -> str:
    line = text.replace("\n", " ").strip()
    return (line[:30] + "…") if len(line) > 30 else line or "新对话"


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/conversations", methods=["GET"])
def api_list_conversations():
    return jsonify({"conversations": list_conversations()})


@app.route("/api/conversations", methods=["POST"])
def api_create_conversation():
    conversation_id = create_conversation()
    ensure_system_message(conversation_id, SYSTEM_PROMPT)
    conv = get_conversation(conversation_id)
    return jsonify({"conversation": conv}), 201


@app.route("/api/conversations/<int:conversation_id>", methods=["GET"])
def api_get_conversation(conversation_id: int):
    conv = get_conversation(conversation_id)
    if not conv:
        return jsonify({"error": "对话不存在"}), 404
    messages = get_messages(conversation_id)
    return jsonify({"conversation": conv, "messages": messages})


@app.route("/api/conversations/<int:conversation_id>", methods=["DELETE"])
def api_delete_conversation(conversation_id: int):
    if not delete_conversation(conversation_id):
        return jsonify({"error": "对话不存在"}), 404
    return jsonify({"ok": True})


def _prepare_chat(body: dict) -> tuple[int, list[dict[str, str]]] | tuple[dict, int]:
    user_message = (body.get("message") or "").strip()
    if not user_message:
        return {"error": "消息不能为空"}, 400

    conversation_id = _parse_conversation_id(body)
    if conversation_id is None:
        conversation_id = create_conversation()
        ensure_system_message(conversation_id, SYSTEM_PROMPT)
    elif not get_conversation(conversation_id):
        return {"error": "对话不存在"}, 404

    ensure_system_message(conversation_id, SYSTEM_PROMPT)
    add_message(conversation_id, "user", user_message)

    conv = get_conversation(conversation_id)
    if conv and conv["title"] == "新对话":
        update_title(conversation_id, _title_from_message(user_message))

    api_messages = get_messages(conversation_id, include_system=True)
    return conversation_id, api_messages


def _api_error_message(exc: requests.HTTPError) -> str:
    detail = ""
    try:
        detail = exc.response.json().get("error", {}).get("message", "")
    except Exception:
        detail = exc.response.text if exc.response else ""
    return detail or f"API 请求失败: {exc}"


@app.route("/api/chat", methods=["POST"])
def chat():
    body = request.get_json(silent=True) or {}
    prepared = _prepare_chat(body)
    if isinstance(prepared[0], dict):
        return jsonify(prepared[0]), prepared[1]

    conversation_id, api_messages = prepared
    use_stream = body.get("stream", True)

    if use_stream:
        return _chat_stream_response(conversation_id, api_messages)

    try:
        reply = call_deepseek(api_messages)
    except requests.HTTPError as exc:
        return jsonify({"error": _api_error_message(exc)}), 502
    except requests.RequestException as exc:
        return jsonify({"error": f"网络错误: {exc}"}), 502
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 500

    add_message(conversation_id, "assistant", reply)
    conv = get_conversation(conversation_id)
    return jsonify(
        {"reply": reply, "conversation_id": conversation_id, "conversation": conv}
    )


def _chat_stream_response(
    conversation_id: int, api_messages: list[dict[str, str]]
) -> Response:
    @stream_with_context
    def generate():
        parts: list[str] = []
        try:
            for piece in stream_deepseek(api_messages):
                parts.append(piece)
                yield _sse_event({"content": piece})

            reply = "".join(parts).strip()
            if not reply:
                yield _sse_event({"error": "API 未返回有效内容"})
                return

            add_message(conversation_id, "assistant", reply)
            conv = get_conversation(conversation_id)
            yield _sse_event(
                {
                    "done": True,
                    "reply": reply,
                    "conversation_id": conversation_id,
                    "conversation": conv,
                }
            )
        except requests.HTTPError as exc:
            yield _sse_event({"error": _api_error_message(exc)})
        except requests.RequestException as exc:
            yield _sse_event({"error": f"网络错误: {exc}"})
        except ValueError as exc:
            yield _sse_event({"error": str(exc)})

    return Response(
        generate(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=5000)
