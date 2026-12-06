#!/usr/bin/env bash
# Serve the atlas locally:  ./scripts/serve.sh  then open http://localhost:8765
cd "$(dirname "$0")/../site" || exit 1
echo "Serving $(pwd) at http://localhost:8765"
exec python3 -m http.server 8765
