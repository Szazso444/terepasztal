# Resource icons of the full chain, painted 2026-10-31

The six icons the sheet of 2026-10-29 (`../resource-icons-2026-10-29/`) left unpainted: `sand`,
`iron_ore`, `copper_ore`, `wire`, `crude` and `diesel`. Each is one file of 512 x 512 on real
transparency (the solid areas stand at alpha 245 to 254, the rim is soft for a few pixels), made
with the sheet's twelve icons as the style reference: bold silhouette, thin dark outline, light from
the upper left, no ground shadow, no text. The author approved them in two rounds (the first two,
then the other four); the review notes say each reads at 32 and 16 px beside the twelve (the contact
sheet `renders/ui-assets/icons/contact.png` stands on his machine).

`node tools/resource-icons.mjs` cuts them out like the sheet's icons (a file holds one icon, so
everything over the edge belongs to it) and lays them into `public/assets/icons.{png,json}` under
the keys the older pictures had. See the tool's header for the steps; `--check` says whether the
shipped atlas is what these files and the sheet build.

| Icon         | Painted as                                |
| ------------ | ----------------------------------------- |
| `sand`       | a low pale-gold mound                     |
| `iron_ore`   | rust-red faceted lumps                    |
| `copper_ore` | rocks with broad turquoise patches        |
| `wire`       | a copper-orange coil with a loose end     |
| `crude`      | a near-black barrel with brown highlights |
| `diesel`     | a red jerrycan with an amber fuel mark    |
