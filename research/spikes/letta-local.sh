#!/usr/bin/env bash
# Runs Letta Code in local mode and records what is actually sent to the model. No external LLM is used.
# HOME is a temporary folder, so your own settings do not change.
set -eu
cd "$(dirname "$0")"
L="$PWD/node_modules/.bin/letta"
export HOME; HOME=$(mktemp -d)
export LETTA_DISABLE_MODS=1 NO_PROXY=127.0.0.1 no_proxy=127.0.0.1
rm -f mock-openai.log
node mock-openai.mjs & M=$!
trap 'kill $M; rm -rf "$HOME"' EXIT
sleep 1
"$L" connect openai-compatible --backend local --base-url http://127.0.0.1:8099/v1 --api-key x
run() { (cd "$HOME" && "$L" -p "こんにちは" --new-agent --backend local -m openai-compatible/mock-1 --output-format json "$@" >/dev/null); }
run --personality blank
run --system-custom SYS-ONLY --toolset none --no-skills --no-system-info-reminder
run --personality blank --permission-mode standard --system-custom SYS-ONLY --toolset none --no-skills --no-system-info-reminder
# Temporary conversation (no memory)
(cd "$HOME" && "$L" -p "こんにちは" --ephemeral --no-skills --permission-mode standard --system-custom SYS-ONLY --toolset none --no-system-info-reminder --backend local -m openai-compatible/mock-1 --output-format json >/dev/null)
node -e '
for (const l of require("fs").readFileSync("mock-openai.log","utf8").trim().split("\n")) {
  const j = JSON.parse(l); if (!j.b) continue;
  console.log("messages:", j.b.messages.map(m => m.role + "=" + JSON.stringify(m.content).length + " chars").join(", "),
    "/ tools:", (j.b.tools || []).length,
    "/ coding assistant:", JSON.stringify(j.b).includes("coding assistant"),
    "/ allow-all instruction:", JSON.stringify(j.b).includes("All tools auto-approved"),
    "/ permission notice:", JSON.stringify(j.b).includes("Permission mode active"));
}'
