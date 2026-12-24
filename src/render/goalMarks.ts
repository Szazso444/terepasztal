/**
 * Small marks over the stations and works that make what the player's goal is short of: the good's
 * icon on a dark disc, ringed amber where the place stands still. One container a place, set a few
 * times a second (`set`); each frame only moves them (`frame`).
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { PAL, hex } from '../art/palette';
import { TILE_H, TILE_W } from '../engine/iso';
import type { AtlasRegistry } from '../engine/atlas';
import { buildingDef, buildingSpan } from '../sim/buildings';
import { STATION_DEFS, stationDef, stationSpan } from '../sim/stations';
import { depotSpot, goalStop, wantsStop } from '../sim/stopSpots';
import { goalMakers } from '../sim/supplyAdvice';
import type { TrainLoop } from '../sim/trainLoop';

/** A maker of a short good, as `goalMakers` names it, with the middle and size of what stands there. */
export interface GoalMarkSource {
  good: string;
  kind: 'station' | 'works';
  id: number;
  /** the middle of the footprint, in tiles */
  cx: number;
  cy: number;
  w: number;
  h: number;
  standing: boolean;
  /** a place where a station is still to be put */
  spot?: boolean;
}

export interface GoalMark {
  key: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  goods: { good: string; standing: boolean }[];
  /** an empty place for a station: drawn low on the ground, with a plus */
  spot?: boolean;
}

/** One mark a place, its goods side by side, each once. */
export function goalMarks(sources: readonly GoalMarkSource[]): GoalMark[] {
  const out = new Map<string, GoalMark>();
  for (const s of sources) {
    const key = `${s.kind}:${s.id}`;
    let m = out.get(key);
    if (!m)
      out.set(
        key,
        (m = {
          key,
          cx: s.cx,
          cy: s.cy,
          w: s.w,
          h: s.h,
          goods: [],
          ...(s.spot ? { spot: true } : {}),
        }),
      );
    if (!m.goods.some((g) => g.good === s.good))
      m.goods.push({ good: s.good, standing: s.standing });
  }
  return [...out.values()];
}

/** The disc's radius and the icon's side, world pixels at zoom 1. */
const RADIUS = 11;
const ICON = 16;
/** Half a tile on the ground, world pixels. */
const HALF_W = TILE_W / 2;
const HALF_H = TILE_H / 2;
/** Clearance over the building's top. */
const GAP = 14;

interface Drawn {
  root: Container;
  said: string;
  x: number;
  y: number;
  spot?: boolean;
}

export class GoalMarksLayer {
  readonly root = new Container();
  private readonly drawn = new Map<string, Drawn>();

  constructor(
    layer: Container,
    private readonly atlas: AtlasRegistry,
    /** where a tile point is drawn, in world pixels */
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    /** how far over its footprint a building of that size reaches, world pixels */
    private readonly height: (w: number, h: number) => number,
  ) {
    this.root.eventMode = 'none';
    layer.addChild(this.root);
  }

  set(marks: readonly GoalMark[]) {
    const live = new Set<string>();
    for (const m of marks) {
      live.add(m.key);
      let d = this.drawn.get(m.key);
      if (!d) {
        d = { root: new Container(), said: '', x: 0, y: 0, spot: m.spot };
        d.root.cullable = true;
        this.root.addChild(d.root);
        this.drawn.set(m.key, d);
      }
      const p = this.surface(m.cx, m.cy);
      d.x = p.x;
      d.y = m.spot ? p.y : p.y - this.height(m.w, m.h) - GAP;
      const said = JSON.stringify(m.goods);
      if (said === d.said) continue;
      d.said = said;
      for (const c of d.root.removeChildren()) c.destroy();
      if (m.spot)
        d.root.addChild(
          new Graphics()
            .moveTo(0, -HALF_H * m.h)
            .lineTo(HALF_W * m.w, 0)
            .lineTo(0, HALF_H * m.h)
            .lineTo(-HALF_W * m.w, 0)
            .closePath()
            .fill({ color: hex(PAL.amber), alpha: 0.35 })
            .stroke({ width: 2, color: hex(PAL.amber) }),
        );
      m.goods.forEach((g, i) => {
        if (!g.good) return;
        const x = (i - (m.goods.length - 1) / 2) * (RADIUS * 2 + 2);
        const disc = new Graphics()
          .circle(x, 0, RADIUS)
          .fill({ color: hex(PAL.outline), alpha: 0.85 })
          .stroke({ width: 2, color: hex(g.standing ? PAL.amber : PAL.white) });
        d.root.addChild(disc);
        const frame = `icons/${g.good}`;
        if (!this.atlas.has(frame)) return;
        const icon = new Sprite(this.atlas.get(frame).texture);
        icon.anchor.set(0.5);
        icon.scale.set(ICON / Math.max(icon.texture.width, icon.texture.height));
        icon.position.set(x, 0);
        d.root.addChild(icon);
      });
    }
    for (const [key, d] of this.drawn)
      if (!live.has(key)) {
        d.root.destroy({ children: true });
        this.drawn.delete(key);
      }
  }

  /** Bob, and keep the same size on screen whatever the zoom, within reason. */
  frame(time: number, zoom: number, visible: boolean) {
    this.root.visible = visible;
    if (!visible) return;
    const scale = Math.min(2.2, Math.max(0.7, 1 / zoom));
    const bob = Math.sin(time * 3) * 2;
    for (const d of this.drawn.values()) {
      // a place on the ground lies still and keeps its tile's size
      d.root.scale.set(d.spot ? 1 : scale);
      d.root.position.set(Math.round(d.x), Math.round(d.spot ? d.y : d.y + bob));
    }
  }
}

/** The marks of the goal the player has set now; none without one. */
export function marksOf(loop: Pick<TrainLoop, 'goal' | 'plan' | 'deps'>): GoalMark[] {
  const goal = loop.goal;
  if (!goal) return [];
  const { builder } = loop.deps;
  const sources: GoalMarkSource[] = [];
  for (const m of goalMakers(loop.plan(goal), loop.deps)) {
    const at = { good: m.good, kind: m.kind, id: m.id, standing: m.state !== 'running' };
    if (m.kind === 'station') {
      const s = builder.stationById(m.id);
      if (s) sources.push({ ...at, cx: s.cx, cy: s.cy, ...stationSpan(s.def, s.rot ?? 0) });
    } else {
      const b = builder.buildings.get(m.id);
      if (!b) continue;
      const span = buildingSpan(buildingDef(b.id), b.rot ?? 0);
      sources.push({ ...at, cx: b.x + (span.w - 1) / 2, cy: b.y + (span.h - 1) / 2, ...span });
    }
  }
  // where the depot it needs would stand well
  for (const b of loop.plan(goal).blockers) {
    const defId =
      b.kind === 'depot'
        ? STATION_DEFS.find((d) => d.depot && (d.gauge ?? 'regular') === b.gauge)?.id
        : b.kind === 'yard' && stationDef(b.defId).depot
          ? b.defId
          : undefined;
    const p = defId && depotSpot(loop, defId);
    if (p)
      sources.push({
        good: '',
        kind: 'station',
        id: -100,
        cx: p.x + 0.5,
        cy: p.y + 0.5,
        w: 2,
        h: 2,
        standing: true,
        spot: true,
      });
  }
  // where the next station would give this train a line
  if (wantsStop(loop, goal)) {
    const stop = goalStop(loop, goal);
    const good = stationDef(stop.defId).produces[0]?.cargo;
    // with no rails for it yet, the place they would run to, else the gates they can start from
    const places = stop.spots.length ? stop.spots : stop.line ? [stop.line.at] : [];
    if (good)
      (places.length ? places : stop.gates).forEach((p, i) =>
        sources.push({
          good: places.length ? good : '',
          kind: 'station',
          id: -1 - i,
          cx: p.x,
          cy: p.y,
          w: 1,
          h: 1,
          standing: true,
          spot: true,
        }),
      );
  }
  return goalMarks(sources);
}
