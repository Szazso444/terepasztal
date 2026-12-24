import { describe, expect, it, vi } from 'vitest';
import { Game } from '../game';
import { defaultAlertSettings } from '../sim/alerts';
import type { Notice } from '../sim/notices';
import { STR } from '../strings';
import { ageUpText } from '../ui/ageUpText';
import type { SaveGame } from '../sim/save';
import { FollowCamera } from '../ui/followCamera';

// the age and the upgrade play sounds; the context that plays them is a browser's
vi.mock('./audio', async (original) => ({
  ...(await original<typeof import('./audio')>()),
  sfx: vi.fn(),
  audio: { setAge: vi.fn() },
}));

/**
 * The notices `src/game.ts` pushes itself, on a stand-in that has the prototype and only the fields
 * these methods read (a `Game` cannot be constructed under Node; gameSave.test.ts does the same).
 */
function standIn(more: Record<string, unknown> = {}) {
  const toasts: string[] = [];
  const pushed: Notice[] = [];
  const host: Record<string, unknown> = Object.create(Game.prototype);
  Object.assign(host, {
    mode: 'play',
    settings: { alerts: defaultAlertSettings() },
    clock: { time: 12.5 },
    toasts: { push: (t: string) => toasts.push(t) },
    notices: { list: [] as Notice[], push: (n: Notice) => pushed.push(n) },
    ui: { toolbar: { refresh() {} } },
    halos: { spawn() {} },
    follow: new FollowCamera(),
    sim: { nextAgeCheck: 99 },
    research: { deal() {} },
    ...more,
  });
  const call = (name: string, ...args: unknown[]) =>
    (host[name] as (...a: unknown[]) => unknown)(...args);
  return { game: host, call, toasts, pushed };
}

describe('the notices the game pushes', () => {
  it('a save from another version is a note, its short line kept for the Toast channel', () => {
    const g = standIn();
    g.call('warnDeprecated', { loadedFrom: 1, migrationNotes: [] } as Partial<SaveGame>);
    expect(g.toasts).toEqual([]);
    expect(g.pushed.map((n) => [n.key, n.type])).toEqual([['save:deprecated', 'note']]);
    expect(g.pushed[0].toast).toBe(STR.settings.olderToast(1));
  });

  it('content a save lost is a note, and no toast of its own', () => {
    const g = standIn();
    g.call('warnPruned', { dropped: [{ id: 'x', count: 1 }], money: 0 });
    expect(g.toasts).toEqual([]);
    expect(g.pushed.map((n) => [n.key, n.type])).toEqual([['save:pruned', 'note']]);
  });

  it('a new age the player entered is a note: its toast, and no popup', () => {
    const g = standIn();
    g.call('onAgeUp', 1);
    expect(g.toasts).toEqual([]);
    expect(g.pushed).toEqual([
      expect.objectContaining({
        key: 'age:1',
        type: 'note',
        text: ageUpText(1),
        target: null,
        good: true,
      }),
    ]);
  });

  it('an age that is ready is the same row, leads to its screen, and begins nothing', () => {
    const g = standIn();
    g.call('onAgeReady', 2);
    expect(g.toasts).toEqual([]);
    expect(g.pushed).toEqual([
      expect.objectContaining({
        key: 'age:ready:2',
        type: 'goal',
        text: STR.hud.ageReady(2),
        target: { kind: 'age' },
      }),
    ]);
  });

  it('an age that begins has the next one looked at at once, not an hour on', () => {
    const sim = { nextAgeCheck: 99 };
    const g = standIn({ sim });
    g.call('onAgeUp', 1);
    expect(sim.nextAgeCheck).toBe(0);
  });

  it('a finished upgrade keeps its own toast and leads to what was upgraded', () => {
    const g = standIn();
    const e = { kind: 'station', name: 'Halt', level: 2, x: 3, y: 4, w: 1, h: 1 };
    g.call('onUpgraded', e);
    const text = STR.upgrade.done('Halt', 2);
    expect(g.toasts).toEqual([text]);
    expect(g.pushed).toEqual([
      expect.objectContaining({
        type: 'note',
        text,
        toast: null,
        target: { kind: 'tile', x: 3, y: 4 },
      }),
    ]);
  });

  it('a house upgrade is the plain line; a station not in the builder falls back to it too', () => {
    const g = standIn({ builder: { stations: [] } });
    g.call('onUpgraded', { kind: 'station', name: 'Halt', level: 2, x: 3, y: 4, w: 1, h: 1 });
    g.call('onUpgraded', { kind: 'house', name: 'Oak House', level: 2, x: 5, y: 6, w: 1, h: 1 });
    expect(g.pushed.map((n) => n.text)).toEqual([
      STR.upgrade.done('Halt', 2),
      STR.upgrade.done('Oak House', 2),
    ]);
    // the house has its halo and notice, no toast of its own
    expect(g.toasts).toEqual([STR.upgrade.done('Halt', 2)]);
  });

  describe('a train arriving', () => {
    const train = { id: 7, name: 'Rocket' };
    const station = { name: 'Halt' };

    it('is no notice while its row is off, as it starts', () => {
      const g = standIn();
      g.call('noteArrival', train, station);
      expect(g.pushed).toEqual([]);
    });

    it('is one for each arrival with any cell of its row on', () => {
      const alerts = defaultAlertSettings();
      alerts.channels.arrived.toast = true;
      const g = standIn({ settings: { alerts } });
      g.call('noteArrival', train, station);
      expect(g.pushed).toEqual([
        expect.objectContaining({
          key: 'arrived:7:12.5',
          type: 'arrived',
          text: STR.notice.arrived('Rocket', 'Halt'),
          target: { kind: 'train', id: 7 },
        }),
      ]);
    });
  });
});

describe('the Map pin cells', () => {
  const list = [
    { key: 'a', type: 'nofuel' },
    { key: 'b', type: 'slow' },
  ] as Notice[];

  it('let through the rows that have a pin', () => {
    const g = standIn({ notices: { list } });
    expect(g.call('pinnedNotices')).toEqual([list[0]]);
  });

  it('follow a row turned off or on', () => {
    const alerts = defaultAlertSettings();
    alerts.channels.nofuel.pin = false;
    alerts.channels.slow.pin = true;
    const g = standIn({ notices: { list }, settings: { alerts } });
    expect(g.call('pinnedNotices')).toEqual([list[1]]);
  });
});

describe('going out to the overview and back', () => {
  /** The fields `setView` reads. */
  const view = () => ({
    tooltip: { stack: { closeAll() {} } },
    ui: {
      overviewBanner: { classList: { toggle() {} } },
      toolbar: { root: { style: {} } },
      townPanel: { show() {} },
      trainPanel: { setOverview() {} },
    },
    build: { setTool() {} },
    overview: {},
    camera: {
      x: 640,
      y: 320,
      zoomIndex: 3,
      destination: { x: 640, y: 320, step: 3 },
      flyOut: vi.fn(),
      flyTo: vi.fn(),
    },
    setHoverTrain() {},
    updateOverviewBanner() {},
  });

  it('glides out to the whole land, and back to where the field was left', () => {
    const v = view();
    const g = standIn({ ...v, viewTarget: 0, fieldCamera: null });
    g.call('setView', 1);
    expect(v.camera.flyOut).toHaveBeenCalledTimes(1);
    Object.assign(v.camera, { x: 0, y: 0, zoomIndex: 0 });
    expect(g.call('savedCamera')).toEqual({ x: 640, y: 320, zoomIndex: 3 });
    g.call('setView', 0);
    expect(v.camera.flyTo.mock.calls).toEqual([[640, 320, { step: 3 }]]);
    expect(g.game.viewTarget).toBe(0);
  });

  it('lands where the camera stands once the player looked elsewhere on the map', () => {
    const v = view();
    const g = standIn({ ...v, viewTarget: 1, fieldCamera: null });
    g.call('setView', 0);
    expect(v.camera.flyTo.mock.calls).toEqual([[640, 320, { step: 1 }]]);
  });

  it('glides down to a tile picked on the map, and cuts to one in the field', () => {
    const v = view();
    const g = standIn({ ...v, viewTarget: 1, fieldCamera: { x: 1, y: 2, step: 0 } });
    g.call('returnToRts', 3, 4);
    expect(v.camera.flyTo).toHaveBeenCalledTimes(1);
    expect(g.game.viewTarget).toBe(0);
    const centerOn = vi.fn();
    g.game.camera = { centerOn, zoomIndex: 3, zoom: 1.5 };
    g.call('returnToRts', 3, 4);
    expect(centerOn).toHaveBeenCalledTimes(1);
    expect(v.camera.flyTo).toHaveBeenCalledTimes(1);
  });

  it('opening it takes the camera off the train followed, and the panel down', () => {
    const follow = new FollowCamera();
    follow.start(7);
    const overview: boolean[] = [];
    const v = view();
    const ui = { ...v.ui, trainPanel: { setOverview: (on: boolean) => overview.push(on) } };
    const g = standIn({ ...v, ui, viewTarget: 0, follow });
    g.call('setView', 1);
    expect(follow.trainId).toBeNull();
    g.call('setView', 0);
    expect(overview).toEqual([true, false]);
  });
});

describe('looking at a notice (focusNotice)', () => {
  const at: Notice = {
    key: 'a',
    kind: 'bad',
    type: 'noroute',
    text: 'a',
    target: { kind: 'tile', x: 3, y: 4 },
  };

  it('goes there in the field view', () => {
    const returnToRts = vi.fn();
    const g = standIn({ viewTarget: 0, returnToRts });
    g.call('focusNotice', at);
    expect(returnToRts.mock.calls).toEqual([[3, 4]]);
  });

  it('takes the camera off the train followed', () => {
    const follow = new FollowCamera();
    follow.start(7);
    const g = standIn({ viewTarget: 0, returnToRts: vi.fn(), follow });
    g.call('focusNotice', at);
    expect(follow.trainId).toBeNull();
  });

  it('glides over the overview and stays in it, and the way out lands there too', () => {
    const returnToRts = vi.fn();
    const flyTo = vi.fn();
    const g = standIn({
      viewTarget: 1,
      returnToRts,
      camera: { flyTo },
      tooltip: { stack: { closeAll() {} } },
      fieldCamera: { x: 1, y: 2, step: 0 },
    });
    g.call('focusNotice', at);
    expect(returnToRts).not.toHaveBeenCalled();
    expect(flyTo.mock.calls).toEqual([[-32, 112, { far: 1 }]]);
    expect(g.game.fieldCamera).toBeNull();
  });

  it('does nothing for a notice with no target', () => {
    const returnToRts = vi.fn();
    const g = standIn({ viewTarget: 0, returnToRts });
    g.call('focusNotice', { ...at, target: null });
    expect(returnToRts).not.toHaveBeenCalled();
  });
});
