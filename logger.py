"""Log file writing for SWVERLD sessions."""

import json
import os
import threading
from datetime import datetime


_log_lock = threading.Lock()


class SessionLogger:
    """Writes request/response entries to log files in various formats."""

    def __init__(self, log_folder="swverld_logs/", log_mode="jsonl_zstd"):
        self.log_folder = log_folder
        self.log_mode = log_mode
        self._log_file = ""

    @property
    def log_file(self):
        if not self._log_file:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M")
            self._log_file = f"swverld_{timestamp}"
        return self._log_file

    def log_entry(self, entry, request_id):
        os.makedirs(self.log_folder, exist_ok=True)

        if self.log_mode == "json":
            self._write_json(entry, request_id)
        elif self.log_mode == "jsonl":
            self._write_jsonl(entry, request_id)
        elif self.log_mode == "jsonl_zstd":
            self._write_jsonl_zstd(entry, request_id)

    def _write_json(self, entry, request_id):
        file_name = f"{self.log_folder}{self.log_file}_{request_id}.json"
        with open(file_name, "w", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False, indent=2) + "\n")

    def _write_jsonl(self, entry, request_id):
        entry["request_id"] = request_id
        with open(f"{self.log_folder}{self.log_file}.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")

    def _write_jsonl_zstd(self, entry, request_id):
        import zstandard as zstd

        with _log_lock:
            file_name = f"{self.log_folder}{self.log_file}.jsonl.zst"
            temp_file_name = f"{self.log_folder}temp_{self.log_file}.jsonl.zst"

            entry["request_id"] = request_id
            new_entry_data = (json.dumps(entry, ensure_ascii=False) + "\n").encode("utf-8")

            cctx = zstd.ZstdCompressor()

            with open(temp_file_name, "wb") as temp_f:
                with cctx.stream_writer(temp_f) as compressor:
                    if os.path.exists(file_name):
                        dctx = zstd.ZstdDecompressor()
                        with open(file_name, "rb") as existing_f:
                            with dctx.stream_reader(existing_f) as decompressor:
                                while True:
                                    chunk = decompressor.read(16384)
                                    if not chunk:
                                        break
                                    compressor.write(chunk)
                    compressor.write(new_entry_data)

            if os.path.exists(file_name):
                os.remove(file_name)
            os.rename(temp_file_name, file_name)
