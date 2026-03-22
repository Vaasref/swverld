"""vLLM (OpenAI-compatible) backend adapter."""

from . import BackendAdapter, register_backend


@register_backend
class VllmBackend(BackendAdapter):
    name = "vllm"

    def classify_request(self, path, json_data):
        return {
            "is_completion": "completion" in path or "generate" in path
                             or "completion" in (json_data or {}),
            "is_chat": "chat" in path,
            "is_tokenization": "tokenize" in path,
        }

    def parse_response(self, parsed_events, path):
        # vLLM uses OpenAI-compatible format: all events are content chunks
        return {"content": parsed_events, "request_info": None}
