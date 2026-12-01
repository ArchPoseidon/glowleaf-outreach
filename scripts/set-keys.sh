#!/bin/bash
# Prompts (hidden input) for the Neon URL and Gemini key and writes them into .env.
# Nothing is echoed or printed back. Leave a prompt empty to keep the current value.
cd "$(dirname "$0")/.." || exit 1
[ -f .env ] || cp .env.example .env

setkey() {
  local key="$1" val="$2"
  KEY="$key" VAL="$val" python3 - <<'PY'
import os, re
k, v = os.environ["KEY"], os.environ["VAL"]
s = open(".env").read()
line = f'{k}="{v}"'
if re.search(rf"^{k}=.*$", s, re.M):
    s = re.sub(rf"^{k}=.*$", lambda m: line, s, flags=re.M)
else:
    s += ("" if s.endswith("\n") else "\n") + line + "\n"
open(".env", "w").write(s)
PY
}

echo "Glowleaf keys -> .env (input is hidden; press Enter to skip one)"
read -r -s -p "Neon DATABASE_URL (postgresql://...): " DB; echo
read -r -s -p "GEMINI_API_KEY: " GK; echo
[ -n "$DB" ] && setkey DATABASE_URL "$DB" && echo "DATABASE_URL saved"
[ -n "$GK" ] && setkey GEMINI_API_KEY "$GK" && echo "GEMINI_API_KEY saved"
echo "Done. Tell Claude 'keys are in'."
