"""Backend adapters for different LLM serving engines.

Each backend knows how to classify requests and parse SSE responses
into the normalized log format that the UI understands.
"""

from abc import ABC, abstractmethod


class BackendAdapter(ABC):
    """Base class for LLM backend adapters."""

    name: str

    @abstractmethod
    def classify_request(self, path: str, json_data: dict | None) -> dict:
        """Return dict with boolean keys: is_completion, is_chat, is_tokenization."""

    @abstractmethod
    def parse_response(self, parsed_events: list[dict], path: str) -> dict:
        """Given a list of parsed SSE JSON objects, return a dict with:
        - "content": list of token/chunk dicts
        - "request_info": optional dict (e.g. llama.cpp final chunk with prompt+timings)
        """

    def clean_request_data(self, json_data: dict) -> dict | None:
        """Optionally strip or transform request JSON before forwarding.
        Return the cleaned dict, or None to leave data unchanged."""
        return None


_registry: dict[str, type[BackendAdapter]] = {}


def register_backend(cls: type[BackendAdapter]) -> type[BackendAdapter]:
    _registry[cls.name] = cls
    return cls


def get_backend(name: str) -> BackendAdapter:
    if name not in _registry:
        # Auto-import built-in backends
        if name == "llama_cpp":
            from . import llama_cpp  # noqa: F401
        elif name == "vllm":
            from . import vllm  # noqa: F401
        else:
            raise ValueError(f"Unknown backend: {name!r}. Available: {list(_registry)}")
    return _registry[name]()
