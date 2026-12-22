# Water life and street things

Two sheets of 4 by 4 painted pieces (Gemini image model; prompt and record beside each picture).

- `waterlife-a1.png`: `tools/bank-sprites.mjs` cuts it into the `banks` atlas, `src/render/waterLife.ts` says what floats where.
- `street-a1.png`: `tools/yard-props.mjs` cuts it into the dressing kit; `forecourt` and `planVerges` in
  `src/render/dressingRules.ts` set the pieces out on the squares and lanes of a grown town.
