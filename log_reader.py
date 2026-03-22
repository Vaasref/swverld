"""Log file reading, session listing, and data extraction for the UI."""

import json
import os
import glob


def read_zst_jsonl(filepath):
    """Read a zstd-compressed JSONL file and return list of parsed JSON objects."""
    import zstandard as zstd
    dctx = zstd.ZstdDecompressor()
    with open(filepath, "rb") as f:
        with dctx.stream_reader(f) as reader:
            data = reader.read().decode("utf-8")
    entries = []
    for line in data.strip().split("\n"):
        if line.strip():
            entries.append(json.loads(line))
    return entries


def read_jsonl(filepath):
    """Read a plain JSONL file."""
    entries = []
    with open(filepath, "r", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                entries.append(json.loads(line))
    return entries


def read_capture_json(filepath):
    """Read a single-capture JSON file and normalize to request/response entries."""
    with open(filepath, "r", encoding="utf-8") as f:
        data = json.load(f)
    entries = []
    if "request" in data:
        entries.append({
            "type": "request",
            "timestamp": data.get("timestamp", ""),
            "endpoint": data.get("endpoint", ""),
            "json": data["request"],
            "request_id": 1,
        })
    if "response" in data:
        resp = data["response"]
        resp["request_id"] = 1
        if "type" not in resp:
            resp["type"] = "response"
        entries.append(resp)
    return entries


def list_sessions(log_folder):
    """List all log files in the log folder, sorted newest first."""
    sessions = []
    patterns = {
        "*.jsonl.zst": "jsonl_zstd",
        "*.jsonl": "jsonl",
        "capture_*.json": "capture",
    }
    for pattern, sess_type in patterns.items():
        for path in glob.glob(os.path.join(log_folder, pattern)):
            name = os.path.basename(path)
            sessions.append({
                "name": name, "path": path,
                "type": sess_type, "size": os.path.getsize(path),
            })
    sessions.sort(key=lambda s: s["name"], reverse=True)
    return sessions


def load_session(log_folder, filename):
    """Load entries from a session file."""
    filepath = os.path.join(log_folder, os.path.basename(filename))
    if not os.path.exists(filepath):
        return None
    if filepath.endswith(".jsonl.zst"):
        return read_zst_jsonl(filepath)
    elif filepath.endswith(".jsonl"):
        return read_jsonl(filepath)
    elif filepath.endswith(".json"):
        return read_capture_json(filepath)
    return None


def group_by_request(entries):
    """Group entries by request_id into request/response pairs."""
    groups = {}
    for entry in entries:
        rid = entry.get("request_id", 0)
        if rid not in groups:
            groups[rid] = {"request_id": rid, "request": None, "response": None}
        if entry.get("type") == "request":
            groups[rid]["request"] = entry
        elif entry.get("type") == "response":
            groups[rid]["response"] = entry
    return sorted(groups.values(), key=lambda g: g["request_id"])


def extract_text_from_response(response_entry):
    """Extract the full generated text from response content chunks."""
    if not response_entry or "content" not in response_entry:
        return ""
    return "".join(chunk.get("content", "") for chunk in response_entry["content"])
