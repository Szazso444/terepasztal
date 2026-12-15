#!/bin/bash
# Rebuild the demo world from the clean base save and export both variants.
# Needs the dev server on http://127.0.0.1:5173 (npm run dev) and `node browser.mjs` running beside it.
cd "$(dirname "$0")"
set -e
node load.mjs base.save.json
node run.mjs clear.js
for s in st0.js st1.js st2.js st3.js st4.js st5.js st6.js soak.js st7.js; do echo "== $s"; node run.mjs lib.js lib2.js "$s"; done
node run.mjs lib.js lib2.js finish.js --out=../late-diesel-electric-age.save.json
echo "== stB.js"; node run.mjs lib.js lib2.js stB.js
node run.mjs lib.js lib2.js finish.js --out=../late-diesel-powered.save.json
