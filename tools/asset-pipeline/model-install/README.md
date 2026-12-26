# Installing a rendered vehicle into the webp rolling atlas

`install_vehicle.py <game> <id>` (python from `renders/loco-blockout/.venv-tools`, `GAME_FACINGS=192`) puts
`models3d/<id>/game_raw` into the game. The old `models3d/tools/install.py` writes `.png` pages and re-packs the big resident
sheet `rolling.webp`, which re-encodes (lossily) every other vehicle's preview frames. This one never touches
`rolling.webp`: the vehicle gets its own pages `rolling-<kind>_<id>-<k>.webp`, its preview frames (facings 0/3/24) go into the
small resident page `rolling-shared-2` (rebuilt from lossless stores in `models3d/_resident/*.pkl`), `rolling.json` gets the
index entry and `locoFit.json` / `gear.json` get the row spliced in as text.
`atlas_proof.py <game> <git ref>` decodes every frame of every page at the ref and in the working tree and counts differences.
The models folder (`models3d`, holding `<id>/parts.json`, `<id>/game_raw` and `tools/install.py`) is named by the
`MODELS3D` environment variable; the scripts are copies of what was run.

Pages are saved near-lossless (`save_page` in `rolling_pack_webp.py`), which needs `cwebp` on the path (Debian package `webp`).
Without it they are saved as ordinary WebP with a printed warning, and plain sides show a grid of blocks in the game.
