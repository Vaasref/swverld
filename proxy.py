"""SWVERLD proxy route — forwards requests to an LLM backend and logs them."""

import json
import os
import signal
import requests as http_requests
from flask import Flask, request, Response, stream_with_context
from datetime import datetime, UTC

from backends import BackendAdapter
from logger import SessionLogger


def parse_sse_events(raw_text):
    """Parse SSE events from raw response text into a list of JSON objects."""
    events = []
    for line in raw_text.split("\n"):
        line = line.strip()
        if not line or not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            continue
        if not data:
            continue
        try:
            events.append(json.loads(data))
        except json.JSONDecodeError:
            events.append({"raw": data})
            print(f"Failed to decode SSE data as JSON: {data}")
    return events


def register_proxy_route(app: Flask, backend: BackendAdapter,
                         backend_url: str, logger: SessionLogger,
                         single_capture: bool = False):
    """Register the catch-all proxy route on the Flask app."""

    request_counter = [0]  # mutable counter

    @app.route("/<path:path>", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    def proxy(path):
        target_url = f"{backend_url}/{path}"
        request_counter[0] += 1
        request_id = request_counter[0]

        headers = {key: value for key, value in request.headers if key != "Host"}
        data = request.get_data()

        try:
            json_data = request.get_json(force=True)
        except Exception:
            json_data = None

        classification = backend.classify_request(path, json_data)
        is_completion = classification["is_completion"]
        is_tokenization = classification["is_tokenization"]

        # Log request if it's a completion or tokenization
        if (is_completion or is_tokenization) and json_data:
            request_log = {
                "timestamp": datetime.now(UTC).isoformat(),
                "type": "request",
                "endpoint": path,
                "json": json_data,
            }
            logger.log_entry(request_log, request_id)

            # Compatibility with token_splitter: strip extra fields
            if "original_prompt" in json_data:
                for key in ("original_prompt", "token_split_ratio",
                            "token_split_seed", "token_split_min_len",
                            "token_split_n_prompt_reuse"):
                    json_data.pop(key, None)
                data = json.dumps(json_data).encode("utf-8")

            # Let backend adapter optionally transform the request
            cleaned = backend.clean_request_data(json_data)
            if cleaned is not None:
                json_data = cleaned
                data = json.dumps(json_data).encode("utf-8")

        # Forward request with streaming
        resp = http_requests.request(
            method=request.method,
            url=target_url,
            headers=headers,
            data=data,
            params=request.args,
            cookies=request.cookies,
            stream=True,
        )

        response_chunks = []

        def generate():
            for chunk in resp.iter_content(chunk_size=None):
                if chunk:
                    response_chunks.append(chunk.decode("utf-8", errors="ignore"))
                    yield chunk

        def log_response_if_needed():
            if is_completion:
                raw_text = "".join(response_chunks)
                parsed_events = parse_sse_events(raw_text)
                result = backend.parse_response(parsed_events, path)

                response_log = {
                    "timestamp": datetime.now(UTC).isoformat(),
                    "type": "response",
                    "endpoint": path,
                    "backend": backend.name,
                    "content": result["content"],
                }
                if result.get("request_info"):
                    response_log["request"] = result["request_info"]
                logger.log_entry(response_log, request_id)

                if single_capture:
                    _save_single_capture(
                        logger.log_folder, backend.name,
                        json_data, path, response_log,
                    )

            elif is_tokenization:
                raw_text = "".join(response_chunks)
                try:
                    resp_json = json.loads(raw_text)
                except Exception:
                    resp_json = {"raw": raw_text}
                response_log = {
                    "timestamp": datetime.now(UTC).isoformat(),
                    "type": "response",
                    "endpoint": path,
                    "json": resp_json,
                }
                logger.log_entry(response_log, request_id)

        streamed_response = stream_with_context(generate())
        final_response = Response(streamed_response, resp.status_code)

        excluded_headers = [
            "content-encoding", "content-length",
            "transfer-encoding", "connection",
        ]
        for key, value in resp.raw.headers.items():
            if key.lower() not in excluded_headers:
                final_response.headers[key] = value

        @final_response.call_on_close
        def on_close():
            log_response_if_needed()

        return final_response


def _save_single_capture(log_folder, backend_name, request_json, endpoint, response_log):
    """Save the full request+response as a single JSON file and exit."""
    os.makedirs(log_folder, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    file_name = f"{log_folder}capture_{timestamp}.json"
    capture = {
        "timestamp": datetime.now(UTC).isoformat(),
        "endpoint": endpoint,
        "backend": backend_name,
        "request": request_json,
        "response": response_log,
    }
    with open(file_name, "w", encoding="utf-8") as f:
        json.dump(capture, f, ensure_ascii=False, indent=2)
    print(f"[single-capture] Saved to {file_name}")
    os.kill(os.getpid(), signal.SIGTERM)
