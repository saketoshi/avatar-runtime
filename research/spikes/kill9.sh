#!/usr/bin/env bash
# 書き込み中のプロセスをSIGKILLで30回落とし、イベントと状態が食い違わないかを見る。
# 電源断は再現していない（OSのキャッシュは残る）。
set -u
cd "$(dirname "$0")"
D=$(mktemp -d)
node --no-warnings journal-kill9.mjs "$D/bench.db" bench
bad=0
for _ in $(seq 1 30); do
  node --no-warnings journal-kill9.mjs "$D/k.db" run & p=$!
  sleep 0.$((RANDOM % 5 + 2)); kill -9 $p; wait $p 2>/dev/null
  o=$(node --no-warnings journal-kill9.mjs "$D/k.db" check)
  case "$o" in *"OK ok") ;; *) bad=$((bad + 1)) ;; esac
done
echo "kill -9 x30: bad=$bad / last: $o"
rm -rf "$D"
[ "$bad" = 0 ]
