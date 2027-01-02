// The members of PixiJS outside its public interface that the frame and memory gains rest on, in
// one list. Each failure says what stops working and where to look when PixiJS is upgraded. The
// behaviour built on them has its own tests (passSkip, shownWalk, chunkCull, incrementalSort,
// mipLevels, groundGl); several of those gains switch themselves off in silence when a member is
// gone, so the game still runs, only slowly.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  Container,
  GlRenderTargetAdaptor,
  GlTextureSystem,
  Mesh,
  MeshGeometry,
  RenderTargetSystem,
  Sprite,
  Texture,
  TextureSource,
} from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { canSkipPass } from './passSkip';
import { ShownWalk } from './shownWalk';

const upgraded = (what: string) => `PixiJS was upgraded? ${what}`;
/** Members of an object by name, whatever its public type says. */
const inner = (o: unknown) => o as Record<string, unknown>;

describe('the internals of PixiJS the gains rest on', () => {
  it('lets the transform pass be told to leave a container out', () => {
    expect(
      canSkipPass(),
      upgraded(
        'passSkip.ts: read updateTransformAndChildren again; while canSkipPass() is false a camera move recomputes every child',
      ),
    ).toBe(true);
    expect(
      typeof inner(new Container())._updateFlags,
      upgraded('passSkip.ts and ChunkCull.passOver set Container._updateFlags to revive a child'),
    ).toBe('number');
  });

  it('walks a layer by collectRenderablesSimple', () => {
    expect(
      ShownWalk.over(new Container()),
      upgraded(
        'shownWalk.ts stands in for Container.collectRenderablesSimple; without it every culled child is read every time the draw list is built',
      ),
    ).not.toBeNull();
  });

  it('counts a change of a container and of its picture', () => {
    const counters = (c: Container) => [
      inner(c)._didContainerChangeTick as number,
      inner(c)._didViewChangeTick as number,
    ];
    const s = new Sprite(Texture.EMPTY);
    const changed = (change: () => void, which: 0 | 1, what: string) => {
      const before = counters(s)[which];
      change();
      expect(
        counters(s)[which],
        upgraded(`ChunkCull measures a child again only when a counter moved: ${what} did not`),
      ).toBeGreaterThan(before);
    };
    changed(() => (s.x = 3), 0, 'position');
    changed(() => (s.tint = 0x808080), 0, 'tint');
    changed(() => (s.visible = false), 0, 'visibility');
    changed(() => (s.texture = Texture.WHITE), 1, 'texture');
  });

  it('tells a child of its depth through depthOfChildModified', () => {
    const layer = new Container({ sortableChildren: true }),
      child = layer.addChild(new Container());
    let told = 0;
    child.depthOfChildModified = () => told++;
    child.zIndex = 4;
    const why = upgraded(
      'incrementalSort.ts takes the place of depthOfChildModified and reads _zIndex; without it the objects layer is sorted wrong',
    );
    expect(told, why).toBe(1);
    expect(inner(child)._zIndex, why).toBe(4);
  });

  it('rounds a vertex only where the round flag is exactly 1', () => {
    const geometry = new MeshGeometry({
      positions: new Float32Array(6),
      uvs: new Float32Array(6),
      indices: new Uint32Array([0, 1, 2]),
    });
    const lib = dirname(createRequire(import.meta.url).resolve('pixi.js'));
    const shader = readFileSync(
      join(lib, 'rendering/high-shader/shader-bits/generateTextureBatchBit.mjs'),
      'utf8',
    );
    const why = upgraded(
      'wireStroke.ts sets Mesh._roundPixels = UNROUNDED so that the flag reads 3: else thin wires snap to device pixels',
    );
    expect(inner(new Mesh({ geometry, texture: Texture.WHITE }))._roundPixels, why).toBe(0);
    expect(shader.match(/aTextureIdAndRound\.x == 1\.?\)/g), why).toHaveLength(2);
  });

  it('holds the WebGL textures where the cuts and restores reach for them', () => {
    const why = (member: string) =>
      upgraded(
        `${member} is gone: see engine/mipLevels.ts, engine/bitmapSheets.ts and render/groundGl.ts; without it vehicle and ground pictures stay whole on the card`,
      );
    expect(new TextureSource()._gpuData, why('TextureSource._gpuData')).toBeDefined();
    for (const [name, owner] of [
      ['getGlSource', GlTextureSystem],
      ['unbind', GlTextureSystem],
      ['bindFramebuffer', GlRenderTargetAdaptor],
      ['_onRenderSurfaceDestroy', RenderTargetSystem],
    ] as const)
      expect(typeof inner(owner.prototype)[name], why(`${owner.name}.${name}`)).toBe('function');
  });
});
