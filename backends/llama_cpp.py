"""llama.cpp backend adapter."""

from . import BackendAdapter, register_backend


@register_backend
class LlamaCppBackend(BackendAdapter):
    name = "llama_cpp"

    def classify_request(self, path, json_data):
        return {
            "is_completion": "completion" in path or "generate" in path
                             or "completion" in (json_data or {}),
            "is_chat": "chat" in path,
            "is_tokenization": "tokenize" in path,
        }

    def parse_response(self, parsed_events, path):
        chunks = []
        request_info = None
        for event in parsed_events:
            if "prompt" in event:
                request_info = event
            else:
                chunks.append(event)
        return {"content": chunks, "request_info": request_info}
