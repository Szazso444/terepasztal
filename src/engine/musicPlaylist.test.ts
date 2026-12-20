import { existsSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  AGE_MUSIC,
  GENERAL_TRACKS,
  lastPlayed,
  MusicPlaylist,
  MusicSelection,
  MUSIC_TITLES,
  MUSIC_TRACKS,
  musicForAge,
  RENAMED_TRACKS,
  rememberPlayed,
  STEAM_TRACKS,
  trackTitle,
  type SessionStore,
} from './musicPlaylist';
import { Rng } from './rng';
import ages from '../data/ages.json';
import credits from '../data/credits.json';

const AGE_IDS = ages.map((a) => a.id);
/** what a game opens on: the Steam set's first track */
const FIRST = '/assets/audio/music/steam/whispering-wheel.mp3';
const PASTORAL = '/assets/audio/music/pastoral-pulse.mp3';
/** every file there is, and the size of one set */
const ALL = MUSIC_TRACKS.length;
const SET = STEAM_TRACKS.length;

/** A tab's storage, which survives the page loads of a test. */
function tab(): SessionStore {
  const items = new Map<string, string>();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
}

/** A browser that refuses the storage it hands out. */
const refusing: SessionStore = {
  getItem: () => {
    throw new DOMException('refused', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('refused', 'QuotaExceededError');
  },
};

describe('the tracks', () => {
  it('lists all eight files, every one of them on disk', () => {
    expect(ALL).toBe(8);
    expect(new Set(MUSIC_TRACKS).size).toBe(8);
    const onDisk = [
      ...readdirSync('public/assets/audio/music'),
      ...readdirSync('public/assets/audio/music/steam').map((f) => `steam/${f}`),
    ].filter((f) => f.endsWith('.mp3'));
    expect(MUSIC_TRACKS.map((t) => t.replace('/assets/audio/music/', '')).sort()).toEqual(
      onDisk.sort(),
    );
  });

  it('opens the Steam set on Whisper Wheel and the general set on Pastoral Pulse', () => {
    expect(STEAM_TRACKS[0]).toBe(FIRST);
    expect(GENERAL_TRACKS[0]).toBe(PASTORAL);
  });

  it('puts every file in exactly one set: the general four and the steam folder four', () => {
    expect(GENERAL_TRACKS).toHaveLength(4);
    expect(STEAM_TRACKS).toHaveLength(4);
    expect([...GENERAL_TRACKS, ...STEAM_TRACKS]).toEqual([...MUSIC_TRACKS]);
    for (const t of GENERAL_TRACKS) expect(STEAM_TRACKS as readonly string[], t).not.toContain(t);
    // a file on disk that no set lists would never play
    const steamDir = readdirSync('public/assets/audio/music/steam').filter((f) =>
      f.endsWith('.mp3'),
    );
    expect(
      [...STEAM_TRACKS].map((t) => t.replace('/assets/audio/music/steam/', '')).sort(),
    ).toEqual(steamDir.sort());
    const topDir = readdirSync('public/assets/audio/music').filter((f) => f.endsWith('.mp3'));
    expect([...GENERAL_TRACKS].map((t) => t.replace('/assets/audio/music/', '')).sort()).toEqual(
      topDir.sort(),
    );
  });

  it('gives every age a non-empty set of files that exist and have a title', () => {
    for (const id of AGE_IDS) {
      const set = musicForAge(id);
      expect(set.length, id).toBeGreaterThan(0);
      for (const file of set) {
        expect(existsSync(`public${file}`), `${id}: ${file}`).toBe(true);
        expect(trackTitle(file), `${id}: ${file}`).not.toBeNull();
      }
    }
  });

  it('plays exactly the steam folder in the Steam Age, and none of it in a later age', () => {
    expect(musicForAge('steam')).toEqual([...STEAM_TRACKS]);
    for (const id of AGE_IDS.filter((i) => i !== 'steam'))
      for (const file of musicForAge(id))
        expect(STEAM_TRACKS as readonly string[], id).not.toContain(file);
    // from Diesel on, the general set until an age gets files of its own
    for (const id of AGE_IDS.filter((i) => i !== 'steam' && !AGE_MUSIC[i].length))
      expect(musicForAge(id), id).toBe(GENERAL_TRACKS);
  });

  it('titles every track, from the credits, and never with a file name', () => {
    expect(Object.keys(MUSIC_TITLES).sort()).toEqual([...MUSIC_TRACKS].sort());
    const credited = credits.credits.filter((c) => c.kind === 'Music').map((c) => c.title);
    expect(credited).toHaveLength(ALL);
    for (const track of MUSIC_TRACKS) {
      const title = trackTitle(track)!;
      expect(title, track).not.toMatch(/\.mp3|\/|-/);
      expect(credited, track).toContain(title);
    }
    expect(new Set(MUSIC_TRACKS.map(trackTitle)).size).toBe(ALL);
  });

  it('gives every track a short title of its own that names nothing else', () => {
    // 'Pastoral Pulse' (14 characters) is the longest that fits the now-playing box at 1280 px
    // whole, measured in the page: no title is longer, so none ends in an ellipsis
    const MOST = 14;
    const titles = MUSIC_TRACKS.map((t) => trackTitle(t)!);
    expect(new Set(titles.map((t) => t.toLowerCase())).size).toBe(ALL);
    for (const t of titles) {
      expect(t.length, t).toBeLessThanOrEqual(MOST);
      // no other game, company, artist or genre label in a title, and no bracketed variants
      expect(t, t).not.toMatch(/genshin|style|zelda|nintendo|mihoyo|ghibli|[()]/i);
    }
  });

  it('keeps no file named after the old titles, and reads an old stored name as the new one', () => {
    for (const [from, to] of Object.entries(RENAMED_TRACKS)) {
      expect(MUSIC_TRACKS, from).not.toContain(from);
      expect(MUSIC_TRACKS, to).toContain(to);
      expect(existsSync(`public${from}`), from).toBe(false);
      expect(existsSync(`public${to}`), to).toBe(true);
      const store = tab();
      store.setItem('terepasztal.musicLast', from);
      expect(lastPlayed(store)).toBe(to);
    }
  });

  it('shows no name for a file the table does not list, or an inherited key, or none', () => {
    expect(trackTitle('/assets/audio/music/diesel/a.mp3')).toBeNull();
    expect(trackTitle('constructor')).toBeNull();
    expect(trackTitle(null)).toBeNull();
  });
});

describe('the playlist', () => {
  it('starts with the original, then plays each mix before repeating', () => {
    const rng = new Rng(19),
      p = new MusicPlaylist(() => rng.next());
    expect(p.tracks[p.current]).toBe(FIRST);
    const opening = [p.current];
    for (let i = 1; i < SET; i++) opening.push(p.next()!);
    expect(new Set(opening).size).toBe(SET);
    let previous = p.current;
    for (let round = 0; round < 100; round++) {
      const played = [];
      for (let i = 0; i < SET; i++) {
        const next = p.next();
        expect(next).not.toBe(previous);
        played.push(next);
        previous = next!;
      }
      expect(new Set(played).size).toBe(SET);
    }
  });
  it('skips unavailable files and terminates if all files fail', () => {
    const p = new MusicPlaylist(() => 0.5),
      failed = new Set([1, 3]);
    for (let i = 0; i < 20; i++) expect([0, 2]).toContain(p.next(failed));
    failed.add(0);
    failed.add(2);
    expect(p.next(failed)).toBeNull();
  });
});

describe('a set opens on its first track once a tab', () => {
  const selection = (store: SessionStore | null, seed = 7) => {
    const rng = new Rng(seed);
    return new MusicSelection(
      () => rng.next(),
      undefined,
      () => lastPlayed(store),
    );
  };

  it('opens on it in a tab that has played nothing: a game starts in the Steam Age', () => {
    expect(selection(tab()).track).toBe(FIRST);
  });

  it('does not open on it again once a track has played, on any number of page loads', () => {
    const store = tab();
    rememberPlayed(selection(store).track!, store);
    for (let load = 1; load < 200; load++) {
      const s = selection(store, load);
      expect(s.track, `page load ${load}`).not.toBe(FIRST);
      rememberPlayed(s.track!, store);
    }
  });

  it('waits until a track has played: the page the title reloads into still opens on it', () => {
    const store = tab();
    selection(store); // the title: fetched ahead and held, heard by nobody
    selection(store);
    expect(selection(store).track).toBe(FIRST);
  });

  it('does not start a page load with what played last', () => {
    for (const last of STEAM_TRACKS)
      for (let seed = 1; seed <= 60; seed++) {
        const store = tab();
        rememberPlayed(last, store);
        expect(selection(store, seed).track, `after ${last}, seed ${seed}`).not.toBe(last);
      }
  });

  it('opens on its first track after a file of another set: that set has not opened yet', () => {
    for (const last of GENERAL_TRACKS) {
      const store = tab();
      rememberPlayed(last, store);
      expect(selection(store).track, last).toBe(FIRST);
    }
  });

  it('plays the rest after a reload, then whole rounds with the first track among them', () => {
    const store = tab();
    rememberPlayed(STEAM_TRACKS[3], store);
    const s = selection(store);
    const rest = new Set([s.track]);
    for (let i = 2; i < SET; i++) rest.add(s.next());
    expect(rest.size).toBe(SET - 1);
    expect(rest.has(FIRST)).toBe(false);
    const round = new Set<string | null>();
    for (let i = 0; i < SET; i++) round.add(s.next());
    expect(round.size).toBe(SET);
  });

  it('shuffles: different page loads start on different tracks', () => {
    const starts = new Set<string | null>();
    for (let seed = 1; seed <= 200; seed++) {
      const store = tab();
      rememberPlayed(STEAM_TRACKS[1], store);
      starts.add(selection(store, seed).track);
    }
    // all but the first track and the track that played last
    expect(starts.size).toBe(SET - 2);
  });

  it('opens on it on every load where storage is refused, and throws nothing', () => {
    expect(() => rememberPlayed(FIRST, refusing)).not.toThrow();
    expect(lastPlayed(refusing)).toBeNull();
    expect(selection(refusing).track).toBe(FIRST);
    expect(selection(null).track).toBe(FIRST);
    expect(() => rememberPlayed(FIRST, null)).not.toThrow();
  });

  it('ignores a file that is gone, and opens on the first track all the same', () => {
    const store = tab();
    rememberPlayed('/assets/audio/music/removed.mp3', store);
    const s = selection(store);
    expect(s.track).toBe(FIRST);
    expect(s.canGoBack).toBe(false);
  });

  it('opens a set the tab has not played on its first track, and one it has on the rest', () => {
    const store = tab();
    const rng = new Rng(3);
    const s = new MusicSelection(
      () => rng.next(),
      table(),
      () => lastPlayed(store),
    );
    rememberPlayed(s.track!, store); // Whisper Wheel has played
    s.setAge('diesel');
    expect(s.track).toBe(DIESEL[0]);
    rememberPlayed(s.track!, store);
    // the general set has not played in this tab: it opens on Pastoral Pulse
    s.setAge('electric');
    expect(s.track).toBe(PASTORAL);
    rememberPlayed(GENERAL_TRACKS[3], store);
    // the steam set, back after a load of an older game, was last played before: first track again
    s.setAge('steam');
    expect(s.track).toBe(FIRST);
    // and the general set, once the tab has played in it, takes its turn
    rememberPlayed(GENERAL_TRACKS[3], store);
    s.setAge('electric');
    expect(s.track).not.toBe(PASTORAL);
    expect(s.track).not.toBe(GENERAL_TRACKS[3]);
  });
});

describe('back and forward', () => {
  const playing = (seed = 11) => {
    const rng = new Rng(seed);
    return new MusicPlaylist(() => rng.next());
  };

  it('has nothing to go back to on the first track', () => {
    const p = playing();
    expect(p.canGoBack()).toBe(false);
    expect(p.back()).toBeNull();
    expect(p.current).toBe(0);
  });

  it('goes back through the tracks played, latest first', () => {
    const p = playing();
    const played = [p.current, p.next()!, p.next()!, p.next()!];
    expect(p.canGoBack()).toBe(true);
    expect([p.back(), p.back(), p.back()]).toEqual([played[2], played[1], played[0]]);
    expect(p.back()).toBeNull();
    expect(p.current).toBe(played[0]);
  });

  it('comes forward again over the same tracks, then on with the round', () => {
    const p = playing();
    const played = [p.current, p.next()!, p.next()!];
    p.back();
    p.back();
    expect([p.next(), p.next()]).toEqual([played[1], played[2]]);
    // the rest of the opening round, with nothing played twice
    const rest = [];
    for (let i = played.length; i < SET; i++) rest.push(p.next()!);
    expect(new Set([...played, ...rest]).size).toBe(SET);
  });

  it('goes back to the track left for a new one, and not past a track that has failed', () => {
    const p = playing();
    const played = [p.current, p.next()!, p.next()!];
    expect(p.canGoBack(new Set([played[0], played[1]]))).toBe(false);
    expect(p.back(new Set([played[1]]))).toBe(played[0]);
  });

  it('skips a failed track on the way forward as well', () => {
    const p = playing();
    const played = [p.current, p.next()!, p.next()!];
    p.back();
    p.back();
    expect(p.next(new Set([played[1]]))).toBe(played[2]);
  });

  it('goes back past a reload, to what played before it', () => {
    const rng = new Rng(5);
    const p = new MusicPlaylist(() => rng.next(), STEAM_TRACKS, STEAM_TRACKS[2]);
    const opened = p.current;
    expect(p.back()).toBe(2);
    expect(p.next()).toBe(opened);
  });

  it('selects the file to play, and says when there is none', () => {
    const rng = new Rng(9);
    const s = new MusicSelection(
      () => rng.next(),
      undefined,
      () => null,
    );
    expect(s.canGoBack).toBe(false);
    expect(s.back()).toBeNull();
    expect(s.track).toBe(FIRST);
    const second = s.next();
    expect(s.back()).toBe(FIRST);
    expect(s.track).toBe(FIRST);
    expect(s.next()).toBe(second);
    for (let i = 0; i < ALL; i++) s.next(true);
    expect(s.track).toBeNull();
    expect(s.canGoBack).toBe(false);
    expect(s.back()).toBeNull();
  });

  it('starts over with a new set: the old set has no place in it', () => {
    const rng = new Rng(9);
    const s = new MusicSelection(
      () => rng.next(),
      table(),
      () => null,
    );
    s.next();
    s.setAge('diesel');
    expect(s.canGoBack).toBe(false);
  });
});

/** The real table, with two files of their own for diesel. */
const DIESEL = ['/assets/audio/music/diesel/a.mp3', '/assets/audio/music/diesel/b.mp3'];
const table = (): Record<string, readonly string[]> => ({ ...AGE_MUSIC, diesel: DIESEL });

describe('music by age', () => {
  it('resolves every age to a set, the general one while the age lists no files', () => {
    for (const id of AGE_IDS) {
      expect(id in AGE_MUSIC).toBe(true);
      const set = musicForAge(id);
      expect(set.length).toBeGreaterThan(0);
      if (!AGE_MUSIC[id].length) expect(set).toBe(GENERAL_TRACKS);
      else expect(set).toBe(AGE_MUSIC[id]);
    }
    expect(musicForAge('no-such-age')).toBe(GENERAL_TRACKS);
    expect(musicForAge(null)).toBe(GENERAL_TRACKS);
    // inherited object keys are not ages
    expect(musicForAge('constructor')).toBe(GENERAL_TRACKS);
    expect(musicForAge('toString')).toBe(GENERAL_TRACKS);
  });

  it('lists nuclear, magnetic and hyper, which play the general set while they list no files', () => {
    for (const id of ['nuclear', 'magnetic', 'hyper']) {
      expect(Object.hasOwn(AGE_MUSIC, id), id).toBe(true);
      const own = AGE_MUSIC[id];
      expect(musicForAge(id)).toBe(own.length ? own : GENERAL_TRACKS);
      expect(musicForAge(id, { ...AGE_MUSIC, [id]: [] })).toBe(GENERAL_TRACKS);
    }
  });

  it("keeps every age's files in its own directory, and every listed file exists", () => {
    for (const [id, set] of Object.entries(AGE_MUSIC))
      for (const file of set) expect(file.startsWith(`/assets/audio/music/${id}/`)).toBe(true);
    for (const file of [...MUSIC_TRACKS, ...Object.values(AGE_MUSIC).flat()])
      expect(existsSync(`public${file}`), file).toBe(true);
  });

  it("plays only an age's own files, the first one first", () => {
    const set = musicForAge('diesel', table());
    expect(set).toEqual(DIESEL);
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed),
        p = new MusicPlaylist(() => rng.next(), set);
      expect(set[p.current]).toBe(DIESEL[0]);
      const played = [p.current];
      for (let i = 0; i < 40; i++) played.push(p.next()!);
      expect(new Set(played.map((i) => set[i]))).toEqual(new Set(DIESEL));
    }
  });

  it('returns null from a set whose files are all unavailable', () => {
    const p = new MusicPlaylist(() => 0.5, DIESEL);
    expect(p.next(new Set([0, 1]))).toBeNull();
  });
});

describe('switching sets', () => {
  it('starts on the Steam set, and reports a change only when the set changes', () => {
    const s = new MusicSelection(
      () => 0.5,
      undefined,
      () => null,
    );
    expect(s.track).toBe(FIRST);
    expect(s.playlist.tracks).toBe(STEAM_TRACKS);
    expect(s.setAge('steam')).toBe(false);
    expect(s.track).toBe(FIRST);
    expect(s.setAge('diesel')).toBe(true);
    expect(s.playlist.tracks).toBe(GENERAL_TRACKS);
    expect(s.track).toBe(PASTORAL);
    // diesel to electric and on to the hidden ages: the same set, nothing restarts
    s.next();
    const playing = s.track;
    for (const id of [...AGE_IDS.filter((i) => i !== 'steam'), null, 'no-such-age'])
      expect(s.setAge(id), String(id)).toBe(false);
    expect(s.track).toBe(playing);
    expect(s.setAge('steam')).toBe(true);
    expect(s.track).toBe(FIRST);
  });

  it('keeps next and back inside the set, whatever the age came from', () => {
    for (const id of AGE_IDS) {
      const s = new MusicSelection(
        () => 0.37,
        undefined,
        () => null,
      );
      s.setAge(id);
      const set = musicForAge(id);
      for (let i = 0; i < 25; i++) expect(set).toContain(s.next());
      for (let i = 0; i < 25; i++) {
        const back = s.back();
        if (back === null) break;
        expect(set).toContain(back);
      }
    }
  });

  it('ignores a stored track of another set, and an old file name, when a set opens', () => {
    for (const stored of [
      ...GENERAL_TRACKS,
      '/assets/audio/music/pastoral-pulse-genshin-style.mp3',
      'garbage',
    ]) {
      const store = tab();
      store.setItem('terepasztal.musicLast', stored);
      const s = new MusicSelection(
        () => 0.5,
        undefined,
        () => lastPlayed(store),
      );
      expect(s.track, stored).toBe(FIRST);
      s.setAge('diesel');
      // the old name is read as the track it was; a general track the tab played is not replayed
      const general = lastPlayed(store);
      expect(GENERAL_TRACKS as readonly string[]).toContain(s.track);
      if (general !== null && (GENERAL_TRACKS as readonly string[]).includes(general))
        expect(s.track, stored).not.toBe(general);
    }
  });

  it("switches to a new age's set at its first file, and only when the set changes", () => {
    const s = new MusicSelection(
      () => 0.5,
      table(),
      () => null,
    );
    expect(s.setAge('steam')).toBe(false);
    s.next();
    expect(s.track).not.toBe(FIRST);
    expect(s.setAge('diesel')).toBe(true);
    expect(s.track).toBe(DIESEL[0]);
    expect(s.setAge('diesel')).toBe(false);
    expect(s.track).toBe(DIESEL[0]);
    for (let i = 0; i < 10; i++) expect(DIESEL).toContain(s.next());
    expect(s.setAge('electric')).toBe(true);
    expect(s.track).toBe(PASTORAL);
  });

  it("falls back to the general set when every file of the age's set fails, then to nothing", () => {
    const s = new MusicSelection(
      () => 0.5,
      table(),
      () => null,
    );
    s.setAge('diesel');
    expect(DIESEL).toContain(s.next(true));
    expect(s.next(true)).toBe(PASTORAL);
    for (let i = 1; i < GENERAL_TRACKS.length; i++)
      expect(GENERAL_TRACKS as readonly string[]).toContain(s.next(true));
    expect(s.next(true)).toBeNull();
    expect(s.track).toBeNull();
    expect(s.next()).toBeNull();
    // the age is still diesel and its files failed: nothing to switch to
    expect(s.setAge('diesel')).toBe(false);
    expect(s.track).toBeNull();
  });

  it('does not go back to a set whose files have all failed', () => {
    const s = new MusicSelection(
      () => 0.5,
      table(),
      () => null,
    );
    s.setAge('diesel');
    s.next(true);
    s.next(true);
    expect(s.track).toBe(PASTORAL);
    // leaving the age plays its own set; coming back to it finds its files failed: general again
    expect(s.setAge('steam')).toBe(true);
    expect(s.track).toBe(FIRST);
    expect(s.setAge('diesel')).toBe(true);
    expect(s.track).toBe(PASTORAL);
    expect(s.setAge('diesel')).toBe(false);
  });

  it('opens a set past a first file that has already failed', () => {
    const s = new MusicSelection(
      () => 0.5,
      table(),
      () => null,
    );
    s.setAge('diesel');
    expect(s.next(true)).toBe(DIESEL[1]);
    s.setAge('steam');
    expect(s.track).toBe(FIRST);
    expect(s.setAge('diesel')).toBe(true);
    expect(s.track).toBe(DIESEL[1]);
  });

  it('tries an age with files even after every other file has failed', () => {
    const s = new MusicSelection(
      () => 0.5,
      table(),
      () => null,
    );
    for (let i = 0; i < MUSIC_TRACKS.length; i++) s.next(true);
    expect(s.track).toBeNull();
    expect(s.setAge('diesel')).toBe(true);
    expect(s.track).toBe(DIESEL[0]);
  });
});
