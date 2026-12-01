#!/bin/bash
# Hidden prompts for the Gmail address and App Password; writes them to .env without echoing them.
cd "$(dirname "$0")/.." || exit 1
[ -f .env ] || cp .env.example .env
setkey() {
  KEY="$1" VAL="$2" python3 - <<'PY'
import os, re
k, v = os.environ["KEY"], os.environ["VAL"]
s = open(".env").read()
line = f'{k}="{v}"'
if re.search(rf"^{k}=.*$", s, re.M): s = re.sub(rf"^{k}=.*$", lambda m: line, s, flags=re.M)
else: s += ("" if s.endswith("\n") else "\n") + line + "\n"
open(".env", "w").write(s)
PY
}
echo "Glowleaf Gmail -> .env (the App Password is hidden; Enter skips one)"
echo "App Password: Google Account > Security > 2-Step Verification > App passwords (16 letters)."
read -r -p "Gmail address (the account that sends and receives): " GU
read -r -s -p "App Password (16 letters, spaces are fine): " GP; echo
GP="${GP// /}"
[ -n "$GU" ] && setkey GMAIL_USER "$GU" && echo "GMAIL_USER saved"
[ -n "$GP" ] && setkey GMAIL_APP_PASSWORD "$GP" && echo "GMAIL_APP_PASSWORD saved"
echo "Next: tell Claude 'gmail is in'."
