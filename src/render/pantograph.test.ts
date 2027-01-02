import { describe, expect, it } from 'vitest';
import { Container, Sprite } from 'pixi.js';
import { tileToWorld, type Vec2 } from '../engine/iso';
import { OverheadLines } from './overheadLines';
import { M_PX, WIRE_M, type OverheadPlan, type WirePoint } from './overheadPlan';
import { PANTOGRAPH } from '../art/electric';
import {
  FOLDED_M,
  Pantographs,
  footOf,
  pantographPicture,
  pantographPose,
  stepOf,
  type PantographFit,
} from './pantograph';
import type { Ground } from './slope';
import { StrokeMesh } from './wireStroke';

const FIT: PantographFit = { at: -0.95, roof: 3.9, kind: 'arm' };

/** A straight wire through `mid` heading `angle`, over a rail climbing `sgx`, `sgy` px a tile. */
function wireThrough(mid: Vec2, angle: number, rail: (x: number, y: number) => number) {
  const contact: WirePoint[] = [];
  for (let i = -24; i <= 24; i++) {
    const x = mid.x + Math.cos(angle) * i * 0.125,
      y = mid.y + Math.sin(angle) * i * 0.125,
      w = tileToWorld(x, y);
    contact.push({ x, y, sx: w.x, sy: w.y + rail(x, y) - WIRE_M * M_PX });
  }
  const plan: OverheadPlan = {
    wires: [
      {
        key: 'a',
        x: Math.round(mid.x),
        y: Math.round(mid.y),
        kind: 'catenary',
        live: true,
        tunnel: false,
        contact,
        carrier: [],
        droppers: [],
        contactShade: [],
        carrierShade: [],
      },
    ],
    masts: [],
    feeders: [],
  };
  return plan;
}

describe('the pantograph', () => {
  it('touches the wire at all 192 headings, on the level and on slopes', () => {
    for (const [sgx, sgy] of [
      [0, 0],
      [-10, 0],
      [0, 10],
    ])
      for (let f = 0; f < 192; f++) {
        const angle = (f * Math.PI * 2) / 192,
          rail = (x: number, y: number) => -30 + sgx * (x - 10) + sgy * (y - 10),
          ground: Ground = { dz: rail(10, 10), sgx, sgy },
          carrier = { x: 10, y: 10, angle, ground },
          foot = footOf(carrier, FIT.at),
          // the wire lies a little beside the body's axis, as on a curve
          mid = { x: foot.x - Math.sin(angle) * 0.08, y: foot.y + Math.cos(angle) * 0.08 },
          lines = new OverheadLines(new Container());
        lines.set(wireThrough(mid, angle, rail));
        const wire = lines.wireAt(foot.x, foot.y, Math.cos(angle), Math.sin(angle))!,
          pose = pantographPose(carrier, FIT, wire, 1),
          // the wire's height where the head is, read off the wire itself
          over = tileToWorld(wire.x, wire.y).y + rail(wire.x, wire.y) - WIRE_M * M_PX;
        expect(Math.abs(pose.head.y - over)).toBeLessThan(0.5);
        expect(Math.abs(pose.head.x - tileToWorld(wire.x, wire.y).x)).toBeLessThan(0.5);
        // the picture's bow stands its step's height over the feet it is put at
        const picture = pantographPicture(FIT.kind, angle, pose),
          bow = picture.y - PANTOGRAPH.steps[picture.step] * M_PX;
        expect(Math.abs(bow - over)).toBeLessThan(0.5);
        // and the shift off the roof is no more than half a step
        expect(Math.abs(picture.y - pose.base.y)).toBeLessThan(0.2 * M_PX);
      }
  });

  it('keeps its foot on the roof at every heading and grade', () => {
    for (let f = 0; f < 192; f++) {
      const angle = (f * Math.PI * 2) / 192,
        ground: Ground = { dz: -20, sgx: -10, sgy: 0 },
        carrier = { x: 6, y: 4, angle, ground },
        pose = pantographPose(carrier, FIT, null, 0),
        foot = footOf(carrier, FIT.at),
        rail = ground.dz + ground.sgx * (foot.x - carrier.x);
      // the body's place is snapped to a sixth of a pixel, the rail under the foot is exact
      expect(Math.abs(pose.base.x - tileToWorld(foot.x, foot.y).x)).toBeLessThan(0.1);
      expect(
        Math.abs(pose.base.y - (tileToWorld(foot.x, foot.y).y + rail - FIT.roof * M_PX)),
      ).toBeLessThan(0.1);
      expect(pose.base.y - pose.head.y).toBeCloseTo(FOLDED_M * M_PX, 6);
    }
  });

  it('rises through the steps and stands on the roof folded', () => {
    const carrier = { x: 10, y: 10, angle: 0, ground: { dz: 0, sgx: 0, sgy: 0 } },
      foot = footOf(carrier, FIT.at),
      w = tileToWorld(foot.x, foot.y),
      wire = { sx: w.x, sy: w.y - WIRE_M * M_PX },
      steps = [0, 0.2, 0.4, 0.6, 0.8, 1].map(
        (u) => pantographPicture('arm', 0, pantographPose(carrier, FIT, wire, u)).step,
      ),
      folded = pantographPose(carrier, FIT, wire, 0),
      picture = pantographPicture('arm', 0, folded);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(stepOf(WIRE_M - FIT.roof));
    expect([picture.x, picture.y]).toEqual([folded.base.x, folded.base.y]);
    // a knee to the front is the picture of the other way round
    expect(pantographPicture('arm', 0, folded, true).frame).toBe('pantograph/arm_24_0');
  });

  it('rises in about a second under a wire it can use, and folds without one', () => {
    const layer = new Container(),
      lines = new OverheadLines(layer),
      rigs = new Pantographs(layer, lines),
      body = new Container(),
      carrier = { x: 10, y: 10, angle: 0, ground: { dz: 0, sgx: 0, sgy: 0 } },
      state = {
        collector: 'pantograph' as const,
        visible: true,
        speed: 1,
        z: 2015,
        tint: 0xffffff,
      },
      run = (seconds: number, over: Partial<typeof state> | { collector: 'shoe' } = {}) => {
        for (let i = 0; i < Math.round(seconds * 20); i++)
          rigs.draw(body, carrier, [FIT], { ...state, ...over }, 0.05);
      };
    const plan = wireThrough(footOf(carrier, FIT.at), 0, () => 0);
    lines.set(plan);
    run(0.5);
    expect(rigs.lifts(body)[0]).toBeCloseTo(0.5, 6);
    run(0.6);
    expect(rigs.lifts(body)[0]).toBe(1);
    run(1.1, { collector: 'shoe' });
    expect(rigs.lifts(body)[0]).toBe(0);
    run(1.1);
    // a dead wire: the engine runs on its battery
    lines.set({ ...plan, wires: [{ ...plan.wires[0], key: 'b', live: false }] });
    run(1.1);
    expect(rigs.lifts(body)[0]).toBe(0);
    lines.set(plan);
    run(1.1);
    run(0.05, { visible: false });
    expect(rigs.lifts(body)[0]).toBe(0);
    rigs.drop(body);
  });

  it('comes back into view as far up as if it had been drawn all along', () => {
    const layer = new Container(),
      lines = new OverheadLines(layer),
      rigs = new Pantographs(layer, lines),
      body = new Container(),
      carrier = { x: 10, y: 10, angle: 0, ground: { dz: 0, sgx: 0, sgy: 0 } },
      state = {
        collector: 'pantograph' as const,
        visible: true,
        speed: 0,
        z: 2015,
        tint: 0xffffff,
      };
    lines.set(wireThrough(footOf(carrier, FIT.at), 0, () => 0));
    // never drawn before, ten seconds after the train was first out of view
    rigs.draw(body, carrier, [FIT], state, 0.05, 10);
    expect(rigs.lifts(body)[0]).toBe(1);
    rigs.drop(body);
    rigs.draw(body, carrier, [FIT], state, 0.05, 0.25);
    expect(rigs.lifts(body)[0]).toBeCloseTo(0.3, 6);
    rigs.setRendered(body, false);
    expect(layer.children.some((c) => c.renderable === false)).toBe(true);
    rigs.setRendered(body, true);
    expect(layer.children.every((c) => c.renderable)).toBe(true);
    rigs.drop(body);
  });

  it('builds its shadow and glint again when the engine turns, as a new one would have them', () => {
    // a vehicle behind every point of the field, so the raised head always takes its glint
    const behind = Array.from({ length: 60 }, (_, i) => ({
      a: { x: -4000, y: i * 20 },
      b: { x: 4000, y: i * 20 },
      z: 0,
    }));
    const rig = (angle: number) => {
      const layer = new Container(),
        lines = new OverheadLines(layer),
        rigs = new Pantographs(layer, lines),
        body = new Container(),
        carrier = { x: 10, y: 10, angle, ground: { dz: 0, sgx: 0, sgy: 0 } };
      const under = (a: number) => {
        carrier.angle = a;
        lines.set(wireThrough(footOf(carrier, FIT.at), a, () => 0));
        lines.glint(behind);
      };
      under(angle);
      const run = (frames: number) => {
        for (let i = 0; i < frames; i++)
          rigs.draw(
            body,
            carrier,
            [FIT],
            { collector: 'pantograph', visible: true, speed: 0, z: 2015, tint: 0xffffff },
            0.05,
          );
      };
      // its own view: the container holding the arms' sprite and its stroke meshes
      const meshes = () => {
        const view = layer.children.find(
          (c) => c.children.some((k) => k instanceof Sprite) && c.children[0] instanceof StrokeMesh,
        )!;
        const [shadow, glint] = view.children.filter((k) => k instanceof StrokeMesh);
        return {
          shadow: Array.from(shadow.geometry.positions),
          glint: glint && glint.visible ? Array.from(glint.geometry.positions) : null,
        };
      };
      return { rigs, body, under, run, meshes };
    };
    const turned = rig(0);
    turned.run(30);
    expect(turned.rigs.lifts(turned.body)[0]).toBe(1);
    const before = turned.meshes();
    expect(before.glint).not.toBeNull();
    for (const angle of [Math.PI / 5, Math.PI / 2 + 0.3, Math.PI]) {
      turned.under(angle);
      turned.run(2);
      const fresh = rig(angle);
      fresh.run(30);
      const now = turned.meshes(),
        want = fresh.meshes();
      expect(now.shadow).toEqual(want.shadow);
      expect(now.glint).toEqual(want.glint);
      // the first turn did change them, so a rig that kept its first strokes fails above
      if (angle === Math.PI / 5) {
        expect(now.shadow).not.toEqual(before.shadow);
        expect(now.glint).not.toEqual(before.glint);
      }
    }
  });

  it('sparks while running, more in winter, never standing', () => {
    const count = (speed: number, winter: boolean) => {
      const layer = new Container(),
        lines = new OverheadLines(layer),
        rigs = new Pantographs(layer, lines),
        body = new Container(),
        carrier = { x: 10, y: 10, angle: 0, ground: { dz: 0, sgx: 0, sgy: 0 } };
      rigs.winter = () => winter;
      lines.set(wireThrough(footOf(carrier, FIT.at), 0, () => 0));
      let sparks = 0,
        lit = 0;
      for (let i = 0; i < 2000; i++) {
        rigs.update(0.05);
        rigs.draw(
          body,
          carrier,
          [FIT],
          { collector: 'multi', visible: true, speed, z: 2015, tint: 0xffffff },
          0.05,
        );
        const now = layer.children.filter((c) => c.label === 'emissive' && c.visible).length;
        if (now > lit) sparks += now - lit;
        lit = now;
      }
      return sparks;
    };
    expect(count(0, false)).toBe(0);
    const summer = count(1, false);
    expect(summer).toBeGreaterThan(20);
    expect(count(1, true)).toBeGreaterThan(summer * 2);
  });
});
