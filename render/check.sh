#!/bin/bash
# bash render/check.sh <game checkout> <out dir> <branch> [<branch> ...]
# Builds develop and develop with the branches merged in (a local merge, never pushed), takes the same frames of both,
# (BASE=<commit> takes another starting point.) develop twice as the control, and compares them. Then look at the pictures yourself: <out>/a, <out>/b, <out>/b/diff.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); GAME=$(cd "$1" && pwd); mkdir -p "$2"; OUT=$(cd "$2" && pwd); shift 2
# REUSE_A=1: keep the first build and its two runs from the last call, build and run only the second.
git -C "$GAME" fetch -q origin develop || true
for b in "$@"; do git -C "$GAME" fetch -q origin "$b" || true; done
BASE=${BASE:-origin/develop}
build() { # <name>
  cd "$OUT/wt-$1"
  npm ci --no-audit --no-fund --loglevel=error >/dev/null
  # handles for the scripts, only in this build
  # (since the playtest chain, 12-23: `if (debugAccess()) window.game = game;`; the handles go in unconditionally)
  sed -i -E 's/^  (if \(debugAccess\(\)\) )?window.game = game;/  window.game = game; (window as any).__rules = rules; (window as any).__content = __c;/; 1i import { content as __c } from "./data/content";' src/main.ts
  grep -q '__rules = rules' src/main.ts || { echo "main.ts changed: the handles did not go in" >&2; exit 1; }
  NODE_ENV=development npx vite build --outDir "$OUT/dist-$1" --emptyOutDir 2>&1 | grep -iE "error|built"
}
run() { node "$HERE/drive.mjs" "$OUT/dist-$1" "${SCRIPT:-$HERE/same.mjs}" "$OUT/$2" > "$OUT/$2.log" 2>&1 || { echo "run $2 failed:"; tail -20 "$OUT/$2.log"; return 1; }; }
if [ -n "${REUSE_A:-}" ]; then BUILDS="b"; RUNS="b"; else BUILDS="a b"; RUNS="a a2 b"; fi
for k in $BUILDS; do git -C "$GAME" worktree remove --force "$OUT/wt-$k" 2>/dev/null || true; git -C "$GAME" worktree add -q --detach "$OUT/wt-$k" "$BASE"; done
# a branch of origin, or else a local branch or commit
for b in "$@"; do
  ref=$(git -C "$GAME" rev-parse -q --verify "origin/$b^{commit}" || git -C "$GAME" rev-parse --verify "$b^{commit}")
  git -C "$OUT/wt-b" -c user.name=render-check -c user.email=render-check@localhost merge -q --no-edit "$ref"
done
start=$SECONDS
P=(); for k in $BUILDS; do build $k & P+=($!); done; for p in "${P[@]}"; do wait $p; done
echo "build: $((SECONDS - start)) s"; start=$SECONDS
for k in $RUNS; do rm -rf "$OUT/$k"; done
P=(); for k in $RUNS; do run "${k%2}" $k & P+=($!); done; for p in "${P[@]}"; do wait $p; done
echo "pictures: $((SECONDS - start)) s"
node "$HERE/cmp.cjs" "$OUT/wt-a" "$OUT/a" "$OUT/a2" "$OUT/b"
for k in a b; do echo "--- page log $k"; grep -E "^(webgl2|shore tile|NOT PAINTED)" "$OUT/$k.log" || true; sed -n '/--- console ---/,$p' "$OUT/$k.log"; done
