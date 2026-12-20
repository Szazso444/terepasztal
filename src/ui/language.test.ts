import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { HU } from '../data/strings.hu';
import { ENGLISH, STR, language, retranslate, setLanguage } from '../strings';
import { content, dataName } from '../data/content';
import { BIOME_DEFS } from '../sim/biomes';
import { RULE_META } from '../sim/rules';
import { fmtInt, fmtMoney } from './numberFormat';
import { screenKey } from './keymap';
import { noteText } from './noteText';

/**
 * The language changes while the page stays: nothing may keep a text it read from the table at
 * load. These tests state that, and the table's side of it: after a change every text of
 * `STR` is the other language's, the content's names, the tuning's labels and the number
 * formats follow, and back again.
 */

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

/** Is `n` run when the module loads (not inside a function, a method or an instance field)? */
function runsAtLoad(n: ts.Node): boolean {
  for (let c = n.parent; c; c = c.parent) {
    if (
      ts.isFunctionLike(c) ||
      ts.isClassStaticBlockDeclaration(c) ||
      (ts.isPropertyDeclaration(c) && !(ts.getCombinedModifierFlags(c) & ts.ModifierFlags.Static))
    )
      return false;
    if (ts.isSourceFile(c)) return true;
  }
  return true;
}

/** Where a module keeps a text of the table, or the language itself, from the moment it loads. */
function keptAtLoad(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const at = (n: ts.Node) => {
    const { line } = src.getLineAndCharacterOfPosition(n.getStart());
    return `${relative(SRC, file).replace(/\\/g, '/')}:${line + 1}`;
  };
  const visit = (n: ts.Node) => {
    // STR.a.b.c read while the module loads: a section (an object) is the table itself, which
    // changes in place; a text or a function is the language of that moment, kept for good
    if (
      ts.isPropertyAccessExpression(n) &&
      !(ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n) &&
      runsAtLoad(n)
    ) {
      const path: string[] = [];
      let e: ts.Expression = n;
      while (ts.isPropertyAccessExpression(e)) {
        path.unshift(e.name.text);
        e = e.expression;
      }
      if (ts.isIdentifier(e) && e.text === 'STR') {
        const indexed = ts.isElementAccessExpression(n.parent) && n.parent.expression === n;
        let v: unknown = STR;
        for (const k of path) v = (v as Record<string, unknown> | undefined)?.[k];
        const section = !!v && typeof v === 'object' && !Array.isArray(v);
        if (indexed || !section) found.push(`${at(n)} STR.${path.join('.')}`);
      }
    }
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 'language' &&
      n.arguments.length === 0 &&
      runsAtLoad(n)
    )
      found.push(`${at(n)} language()`);
    ts.forEachChild(n, visit);
  };
  visit(src);
  return found;
}

describe('no module keeps a text at load', () => {
  // The only module that reads the language as it loads is the one that holds it.
  const own = (f: string) => relative(SRC, f).replace(/\\/g, '/') === 'strings.ts';
  it('reads no text or function of STR, and not language(), outside a function', () => {
    const kept = sources(SRC)
      .filter((f) => !own(f))
      .flatMap(keptAtLoad);
    expect(kept).toEqual([]);
  }, 120_000);
});

/** Every plain text and every function of a table, by path. */
function walk(t: unknown, path: string[] = [], out: [string[], unknown][] = []) {
  if (t && typeof t === 'object' && !Array.isArray(t))
    for (const [k, v] of Object.entries(t)) walk(v, [...path, k], out);
  else out.push([path, t]);
  return out;
}
const at = (t: unknown, path: string[]) =>
  path.reduce((v, k) => (v as Record<string, unknown>)?.[k], t);

describe('setLanguage', () => {
  afterEach(() => {
    setLanguage('en');
  });

  it('writes every text of the other table into STR, and back', () => {
    expect(language()).toBe('en');
    expect(setLanguage('hu')).toBe(true);
    expect(language()).toBe('hu');
    for (const [path, v] of walk(HU)) {
      const now = at(STR, path);
      if (typeof v === 'function') expect(typeof now, path.join('.')).toBe('function');
      else expect(now, path.join('.')).toEqual(v);
    }
    expect(setLanguage('hu')).toBe(false);
    setLanguage('en');
    for (const [path, v] of walk(ENGLISH)) {
      const now = at(STR, path);
      if (typeof v === 'function') expect(typeof now, path.join('.')).toBe('function');
      else expect(now, path.join('.')).toEqual(v);
    }
  });

  it('gives the functions of the table in the new language', () => {
    const sample = [3, 'x', 2];
    const same = (lang: 'en' | 'hu', table: typeof ENGLISH) => {
      setLanguage(lang);
      for (const [path, v] of walk(table)) {
        if (typeof v !== 'function') continue;
        let want: unknown;
        try {
          want = (v as (...a: unknown[]) => unknown)(...sample);
        } catch {
          continue;
        }
        const got = (at(STR, path) as (...a: unknown[]) => unknown)(...sample);
        expect(got, path.join('.')).toEqual(want);
      }
    };
    same('hu', HU as unknown as typeof ENGLISH);
    same('en', ENGLISH);
  });

  it('keeps a section the same object, so a module that kept one follows', () => {
    const section = STR.hud;
    const toasts = STR.landmarks.toasts;
    setLanguage('hu');
    expect(STR.hud).toBe(section);
    expect(STR.landmarks.toasts).toBe(toasts);
    expect(section.pause).toBe(HU.hud.pause);
    expect(toasts.lost).not.toBe(ENGLISH.landmarks.toasts.lost);
  });

  it('follows with the number formats', () => {
    const en = [fmtInt(1234567), fmtMoney(-2500)];
    setLanguage('hu');
    expect(fmtInt(1234567)).toBe(`1${HU.format.thousandsMark}234${HU.format.thousandsMark}567`);
    expect(fmtMoney(1234)).toBe(HU.format.money(`1${HU.format.thousandsMark}234`));
    setLanguage('en');
    expect([fmtInt(1234567), fmtMoney(-2500)]).toEqual(en);
  });

  it('follows with the names of the content and the tuning, and the data keeps English', () => {
    const cargo = content.cargo[0];
    const english = { name: cargo.name, biome: BIOME_DEFS[1].name, rule: RULE_META[0].label };
    setLanguage('hu');
    expect(cargo.name).not.toBe(english.name);
    expect(dataName(cargo)).toBe(english.name);
    expect(BIOME_DEFS[1].name).not.toBe(english.biome);
    expect(RULE_META[0].label).not.toBe(english.rule);
    setLanguage('en');
    expect(cargo.name).toBe(english.name);
    expect(BIOME_DEFS[1].name).toBe(english.biome);
    expect(RULE_META[0].label).toBe(english.rule);
  });

  it('follows with the key names and the notes, and the keys themselves stay', () => {
    const keys = ['depot', 'market', 'crafting', 'roster', 'contracts'].map(screenKey);
    const note = ENGLISH.trainNote.onContract;
    setLanguage('hu');
    expect(['depot', 'market', 'crafting', 'roster', 'contracts'].map(screenKey)).toEqual(keys);
    expect(STR.guide.keyNames).toEqual(HU.guide.keyNames);
    // a note the simulation keeps in English is shown in Hungarian
    expect(noteText(ENGLISH.traffic.jammed)).toBe(HU.traffic.jammed);
    expect(typeof note).toBe('function');
    setLanguage('en');
    expect(noteText(ENGLISH.traffic.jammed)).toBe(ENGLISH.traffic.jammed);
  });

  it('says a text again in the new language, and not what a player wrote', () => {
    const before = STR.market.settled('x');
    const plain = STR.settings.noSave;
    const named = STR.settings.slotDeleted('Mine');
    setLanguage('hu');
    expect(retranslate(plain)).toBe(HU.settings.noSave);
    expect(retranslate(named)).toBe(HU.settings.slotDeleted('Mine'));
    expect(retranslate(before)).toBe(HU.market.settled('x'));
    expect(retranslate('a name the player typed')).toBeNull();
  });
});
