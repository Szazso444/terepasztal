import type { AtlasRegistry } from '../engine/atlas';
import type { BogieStyle, LocoDef, WagonDef } from '../data/content';
import { cargoClass } from '../sim/cargo';
import type { BogieKind, PartKind } from '../sim/body';
import type { RGB } from './palette';

/** Narrow-gauge stock is drawn narrower, on rails half as far apart: its frames carry `_n`. */
function gaugeTag(def: { gauge?: string }) {
  return def.gauge === 'narrow' ? '_n' : '';
}

/**
 * Locomotive part frame. A rendered sprite of the prototype itself (`loco_<id>_…`) wins; then the
 * body/size/paint the generators draw, with fallbacks so content-editor bodies or paints never
 * leave a train invisible.
 */
export function locoFrame(
  atlas: Pick<AtlasRegistry, 'has'>,
  def: LocoDef,
  facing: number,
  part: PartKind = 'body',
): string {
  const size = `${def.size ?? 'small'}${gaugeTag(def)}`;
  const fb =
    def.type === 'electric' ? 'electric_box' : def.type === 'diesel' ? 'diesel_hood' : 'steam_std';
  const tries = [
    `rolling/loco_${def.id}_${part}_f${facing}`,
    `rolling/loco_${def.body}_${size}_${def.paint}_${part}_f${facing}`,
    `rolling/loco_${def.body}_${size}_iron_${part}_f${facing}`,
    `rolling/loco_${fb}_${size}_${def.paint}_${part}_f${facing}`,
    `rolling/loco_${fb}_${size}_iron_${part}_f${facing}`,
    `rolling/loco_${fb}_small${gaugeTag(def)}_iron_body_f${facing}`,
    `rolling/loco_${fb}_small_iron_body_f${facing}`,
    `rolling/loco_steam_std_small_iron_body_f${facing}`,
  ];
  return tries.find((t) => atlas.has(t)) ?? tries[tries.length - 1];
}
/**
 * Wagon frame: the wagon's own rendered model (`wagon_<id>_<part>_f<n>`), its own single sprite
 * (`wagon_<id>_f<n>`), then body/size/paint with fallbacks.
 */
export function wagonFrame(
  atlas: Pick<AtlasRegistry, 'has'>,
  def: WagonDef,
  facing: number,
  part: PartKind = 'body',
): string {
  const size = `${def.size ?? 'small'}${gaugeTag(def)}`;
  const tries = [
    `rolling/wagon_${def.id}_${part}_f${facing}`,
    `rolling/wagon_${def.id}_f${facing}`,
    `rolling/wagon_${def.body}_${size}_${def.paint}_f${facing}`,
    `rolling/wagon_${def.body}_${size}_iron_f${facing}`,
    `rolling/wagon_${def.body}_small_iron_f${facing}`,
    `rolling/wagon_flat_small_wood_f${facing}`,
  ];
  return tries.find((t) => atlas.has(t)) ?? tries[tries.length - 1];
}
/**
 * The stem of a vehicle's own rendered sprites (`rolling/loco_<id>`, `rolling/wagon_<id>`), or null
 * when it has none. An engine's own frames are always looked up by its id (as they always were); a
 * wagon has them only once a rendered model is installed for it (gear.json + locoFit.json, `sprite`).
 */
export function ownModelStem(
  kind: 'loco' | 'wagon',
  def: { id: string; spriteGear?: boolean },
): string | null {
  if (kind === 'loco') return `rolling/loco_${def.id}`;
  return def.spriteGear ? `rolling/wagon_${def.id}` : null;
}
/** The style of the bogie at `index` under `part`, counted from the part's own front. */
export function bogieStyleOf(
  style: BogieStyle | undefined,
  part: PartKind,
  index: number,
): string | undefined {
  const s = typeof style === 'object' ? style[part] : style;
  // a list shorter than the bogies repeats its last entry
  return Array.isArray(s) ? s[Math.min(index, s.length - 1)] : s;
}
/** A styled bogie's own sprite when the atlas has it, else the generic truck of that kind. */
export function bogieFrame(
  atlas: Pick<AtlasRegistry, 'has'>,
  style: string | undefined,
  kind: BogieKind,
  facing: number,
  narrow = false,
): string {
  const own = style ? `rolling/bogie_${style}_f${facing}` : null;
  if (own && atlas.has(own)) return own;
  const thin = `rolling/${kind}_n_f${facing}`;
  return narrow && atlas.has(thin) ? thin : `rolling/${kind}_f${facing}`;
}
/**
 * The frame of a building turned to rotation `rot` (taken mod 4, negative values too). `key` is
 * the frame the game asks for unturned; a depot's and a long station's already carries
 * `_r<rot % 2>`. Rotation 0 is `key` itself; any other is `${key}_r${rot}` when the atlas has
 * it, else `key`, so a building without a turned picture keeps its usual one. A code-drawn turn
 * is not one: it never stands in for a painted building.
 */
export function structureFrame(
  atlas: { has(key: string): boolean; painted?(key: string): boolean },
  key: string,
  rot: number,
): string {
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return key;
  const turned = `${key}_r${r}`;
  if (!atlas.has(turned)) return key;
  return atlas.painted?.(key) && !atlas.painted(turned) ? key : turned;
}
/** How many different piles of crates there are, for the loads laid along a flat wagon. */
export const CRATE_PILES = 3;
/**
 * The cargo overlay frame; narrow wagons have their own, smaller heaps and crates, and a wagon `own`
 * with a deep body a heap made to its opening (`LoadFit.own`). `pile` counts the loads along a wagon
 * (any whole number from 0): crates lie in `CRATE_PILES` different piles, everything else in one.
 */
export function loadFrame(kind: string, facing: number, narrow: boolean, own?: string, pile = 0) {
  const n = kind === 'crates' && !narrow && !own ? pile % CRATE_PILES : 0;
  return `rolling/load_${kind}${narrow ? '_n' : ''}${own ? `_${own}` : ''}${n ? `_${n + 1}` : ''}_f${facing}`;
}
/** What lies on an open wagon. */
export type LoadKind = 'heap' | 'logs' | 'bales' | 'crates' | 'none';
/** Which cargo overlay a wagon shows for a cargo (none for liquids, people and closed wagons). */
export function loadKind(def: WagonDef, cargo?: string | null): LoadKind {
  const cls = cargo ? cargoClass(cargo) : def.carries;
  if (cls === 'liquid' || def.body === 'tank' || cls === 'people') return 'none';
  // under a roof the load is out of sight: an overlay would float on top of it
  if (def.body === 'box' || def.body === 'coach' || def.body === 'van') return 'none';
  if (def.service) return 'none';
  // its own model is closed on top (a covered hopper): the heap would stand on the lid
  if (def.load?.none) return 'none';
  if (cls === 'mineral') return 'heap';
  if (cargo === 'wheat') return 'bales';
  return !cargo || cargo === 'wood' ? 'logs' : 'crates';
}
/** How much of its cargo's colour a pile of crates takes on. */
const CRATE_TINT = 0.25;
/**
 * The tint of a load with a cargo of colour `col`. Heaps, logs and bales are drawn in grey and take the
 * whole colour, as do the narrow crates; the goods of the regular wagons have colours of their own,
 * which the full one would turn into a single brown.
 */
export function loadTint(kind: string, narrow: boolean, col: RGB): RGB {
  if (kind !== 'crates' || narrow) return col;
  const part = (v: number) => Math.round(255 - (255 - v) * CRATE_TINT);
  return [part(col[0]), part(col[1]), part(col[2])];
}
