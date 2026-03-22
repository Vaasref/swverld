"""SWVERLD Log Viewer UI — Flask Blueprint with API routes and HTML page."""

import json
import os
from flask import Blueprint, jsonify, request as flask_request, Response, render_template

from log_reader import list_sessions, load_session, group_by_request, extract_text_from_response

ui_bp = Blueprint(
    "swverld_ui", __name__,
    template_folder="templates",
    static_folder="static",
    static_url_path="/static",
)

LOG_FOLDER = "swverld_logs/"


# --- API Endpoints ---

@ui_bp.route("/api/sessions")
def api_sessions():
    return jsonify(list_sessions(LOG_FOLDER))


@ui_bp.route("/api/session/<path:filename>")
def api_session(filename):
    entries = load_session(LOG_FOLDER, filename)
    if entries is None:
        return jsonify({"error": "Session not found"}), 404
    groups = group_by_request(entries)

    def generate():
        for g in groups:
            item = {"request_id": g["request_id"]}

            if g["request"]:
                req_json = g["request"].get("json", {})
                item["timestamp"] = g["request"].get("timestamp", "")
                item["endpoint"] = g["request"].get("endpoint", "")
                item["prompt"] = req_json.get("prompt", "") or req_json.get("content", "")
                item["model"] = req_json.get("model", "")
                item["params"] = {k: v for k, v in req_json.items() if k not in ("prompt",)}
                item["request_full"] = g["request"]
            elif g["response"]:
                item["endpoint"] = g["response"].get("endpoint", "")

            if g["response"]:
                ep = item.get("endpoint", "")
                is_tokenization = "tokenize" in ep
                if is_tokenization:
                    item["generated_text"] = json.dumps(g["response"].get("json", {}), indent=2)
                    item["token_count"] = 0
                    item["response_full"] = g["response"]
                    item["is_tokenization"] = True
                else:
                    item["generated_text"] = extract_text_from_response(g["response"])
                    item["token_count"] = len(g["response"].get("content", []))
                    item["response_full"] = g["response"]
                    tokens = []
                    for chunk in g["response"].get("content", []):
                        tok = {"text": chunk.get("content", "")}
                        probs = chunk.get("completion_probabilities", [])
                        if probs:
                            tok["id"] = probs[0].get("id")
                            tok["logprob"] = probs[0].get("logprob")
                            top = probs[0].get("top_logprobs", [])
                            chosen_id = probs[0].get("id")
                            if chosen_id is not None:
                                for a in top:
                                    if a.get("id") == chosen_id:
                                        real_bytes = a.get("bytes", [])
                                        if real_bytes:
                                            tok["text"] = bytes(real_bytes).decode("utf-8", errors="replace")
                                        elif not tok["text"]:
                                            tok["text"] = a.get("token", "")
                                        break
                            tok["alternatives"] = [
                                {"id": a.get("id"), "token": a.get("token", ""), "logprob": a.get("logprob")}
                                for a in top
                            ]
                        tokens.append(tok)
                    item["tokens"] = tokens

            ep = item.get("endpoint", "")
            if not item.get("is_tokenization") and "tokenize" in ep:
                item["is_tokenization"] = True

            yield json.dumps(item, ensure_ascii=False) + "\n"

    return Response(generate(), content_type="application/x-ndjson")


@ui_bp.route("/api/export", methods=["POST"])
def api_export():
    """Export selected items to a JSONL file, appending if it already exists."""
    data = flask_request.get_json(force=True)
    export_path = data.get("path", "dpo_export.jsonl")
    items = data.get("items", [])
    if not items:
        return jsonify({"error": "No items to export"}), 400

    export_path = os.path.basename(export_path)
    if not export_path:
        export_path = "dpo_export.jsonl"

    with open(export_path, "a", encoding="utf-8") as f:
        for item in items:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")

    return jsonify({"status": "ok", "path": export_path, "appended": len(items)})


# --- HTML UI ---

@ui_bp.route("/")
def index():
    resp = Response(render_template("index.html"), content_type="text/html")
    resp.headers["Cache-Control"] = "no-store"
    return resp
