# Water life and street things

Two sheets of 4 by 4 painted pieces (Gemini image model; prompt and record beside each picture).

- `waterlife-a1.png`: `tools/bank-sprites.mjs` cuts it into the `banks` atlas, `src/render/waterLife.ts` says what floats where.
- `street-a1.png` (motor cars, telephone box, letter box, news stand, tram shelter, organ and more) is not in the game yet: it
  is for the squares and lanes of a grown town (`tools/yard-props.mjs`, `forecourt` and `planVerges` in
  `src/render/dressingRules.ts`).
