#!/bin/sh
# Start SWVERLD — creates venv and installs dependencies if needed.
# Works from any shell (fish, bash, zsh, etc.) via the #!/bin/sh shebang.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# Create venv if missing
if [ ! -d .venv ]; then
    echo "[swverld] Creating virtual environment..."
    python3 -m venv .venv
fi

# Activate venv
. .venv/bin/activate

# Install dependencies if needed
if ! python -c "import flask, requests, zstandard" 2>/dev/null; then
    echo "[swverld] Installing dependencies..."
    pip install -r requirements.txt
fi

python swverld.py "$@"
