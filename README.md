# SWVERLD

**Stop Wasting Valuable Efficient Reinforcement Learning Data**

SWVERLD is a transparent HTTP proxy that sits between your application and a local LLM backend. It logs every request and response, then provides a web UI to browse, compare, and diff the captured sessions.

It was built to observe what actually gets sent to the model — prompts, context windows, token counts, timing — so you can understand and improve your LLM pipeline without modifying application code.

## Features

- **Transparent proxy** — drop-in between your app and llama.cpp / vLLM, no code changes needed
- **Full logging** — every request/response pair captured in compact zstd-compressed JSONL
- **Web UI** — browse sessions, filter by request type, expand/collapse entries
- **Prompt diff view** — three modes (Differences / Comparison / All) to see exactly what changed between consecutive prompts
  - Sliding context window detection (patience-diff anchoring)
  - Word-level inline diffs with additions, removals, and replacements
  - Stopping string highlighting
- **Single-capture mode** — grab one request/response and save it as a standalone JSON file
- **Backend adapters** — pluggable support for llama.cpp and vLLM (OpenAI-compatible) APIs

## Quick Start

### Requirements

- Python 3.10+

### Run

The start script handles everything — virtual environment, dependencies, and launch:

```bash
./start_swverld.sh
```

Or with options:

```bash
./start_swverld.sh --backend llama_cpp --back-port 8080 --front-port 8081
```

You can also set up manually:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python swverld.py
```

Then point your application at `http://localhost:8081` instead of your LLM backend, and open `http://localhost:8081/swverld_ui/` in a browser to view logs.

### CLI Options

| Flag | Description | Default |
|------|-------------|---------|
| `--backend` | Backend type: `llama_cpp` or `vllm` | `llama_cpp` |
| `--backend-url` | Full backend URL | `http://localhost:8001` |
| `--back-port` | Shorthand for `--backend-url http://localhost:<port>` | — |
| `--front-port` | Port SWVERLD listens on | `8081` |
| `--ui-port` | Run the log viewer UI on a separate port | — |
| `--single-capture` | Capture one request/response pair, save as JSON, then exit | — |

Environment variables `SWVERLD_BACKEND` and `SWVERLD_BACKEND_URL` can also be used.

## Architecture

```
┌──────────┐       ┌─────────┐       ┌─────────────┐
│ Your App │─────▶│ SWVERLD │─────▶│ LLM Backend │
│          │◀─────│  proxy  │◀─────│ (llama.cpp) │
└──────────┘       └────┬────┘       └─────────────┘
                        │
                   ┌────▼────┐
                   │  Logs   │
                   │ (.jsonl │
                   │  .zst)  │
                   └────┬────┘
                        │
                   ┌────▼────┐
                   │  Web UI │
                   │ /swverld│
                   │  _ui/   │
                   └─────────┘
```

### Key Files

| File | Purpose |
|------|---------|
| `swverld.py` | Main entry point — Flask app setup and CLI |
| `proxy.py` | HTTP proxy, SSE parsing, request/response logging |
| `logger.py` | Log file writer (JSON, JSONL, JSONL+zstd) |
| `log_reader.py` | Log file reader (handles zstd decompression) |
| `ui_routes.py` | Flask blueprint for the web UI API |
| `backends/` | Pluggable backend adapters (llama.cpp, vLLM) |
| `static/` | Frontend JS/CSS (diff algorithm, rendering, main app) |
| `templates/` | HTML template for the UI |
| `start_swverld.sh` | Start script — venv setup, dependency install, launch |
| `requirements.txt` | Python dependencies |

## Adding a Backend

Create a new file in `backends/` that subclasses `BackendAdapter`:

```python
from backends import BackendAdapter, register_backend

class MyBackend(BackendAdapter):
    name = "my_backend"

    def classify_request(self, path, json_data):
        return {"is_completion": True, "is_chat": False, "is_tokenization": False}

    def parse_response(self, parsed_events, path):
        return {"content": [...], "request_info": {...}}

register_backend(MyBackend)
```

Then use `--backend my_backend`.

## License

This project is provided as-is. See [LICENSE](LICENSE) for details (if present).
