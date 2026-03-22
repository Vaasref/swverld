"""SWVERLD — LLM proxy logger with log viewer UI.

Usage:
    python swverld.py [--backend llama_cpp|vllm] [--backend-url URL]
                      [--front-port PORT] [--back-port PORT] [--ui-port PORT]
                      [--single-capture]
"""

import argparse
import os
import threading

from flask import Flask, redirect

from backends import get_backend
from logger import SessionLogger
from proxy import register_proxy_route
from ui_routes import ui_bp


def create_app(backend_name, backend_url, log_folder="swverld_logs/",
               single_capture=False):
    """Create and configure the main Flask app."""
    app = Flask(__name__)
    app.register_blueprint(ui_bp, url_prefix="/swverld_ui")

    backend = get_backend(backend_name)
    logger = SessionLogger(log_folder=log_folder)
    register_proxy_route(app, backend, backend_url, logger,
                         single_capture=single_capture)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SWVERLD - LLM proxy logger")
    parser.add_argument("--single-capture", action="store_true",
                        help="Capture one full request/response, save as JSON, then exit.")
    parser.add_argument("--backend", choices=["llama_cpp", "vllm"], default=None,
                        help="Backend type (overrides SWVERLD_BACKEND env var)")
    parser.add_argument("--backend-url", default=None,
                        help="Backend URL (overrides SWVERLD_BACKEND_URL env var)")
    parser.add_argument("--front-port", type=int, default=8081,
                        help="Frontend port to listen on (default: 8081)")
    parser.add_argument("--back-port", type=int, default=None,
                        help="Backend port on localhost (sets URL to http://localhost:<port>)")
    parser.add_argument("--ui-port", type=int, default=None,
                        help="Run the log viewer UI on a separate port (e.g. 8082)")
    args = parser.parse_args()

    backend_type = args.backend or os.environ.get("SWVERLD_BACKEND", "llama_cpp")
    backend_url = os.environ.get("SWVERLD_BACKEND_URL", "http://localhost:8001")
    if args.back_port:
        backend_url = f"http://localhost:{args.back_port}"
    if args.backend_url:
        backend_url = args.backend_url

    if args.single_capture:
        print(f"[single-capture] Waiting for one completion request "
              f"(backend={backend_type} @ {backend_url})...")

    app = create_app(backend_type, backend_url,
                     single_capture=args.single_capture)

    if args.ui_port:
        ui_app = Flask(__name__ + "_ui")
        ui_app.register_blueprint(ui_bp, url_prefix="/swverld_ui")

        @ui_app.route("/")
        def ui_root():
            return redirect("/swverld_ui/")

        ui_thread = threading.Thread(
            target=lambda: ui_app.run(host="0.0.0.0", port=args.ui_port, threaded=True),
            daemon=True,
        )
        ui_thread.start()
        print(f"[swverld] UI available at http://localhost:{args.ui_port}/swverld_ui/")

    print(f"[swverld] UI also available at http://localhost:{args.front_port}/swverld_ui/")
    app.run(host="0.0.0.0", port=args.front_port, threaded=True)
