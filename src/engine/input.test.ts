import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from './input';

/** A real `Input` on stand-ins for the window, the document and the canvas. */
function browserInput() {
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: unknown) => void) =>
      handlers.set(type, [...(handlers.get(type) ?? []), fn]),
  });
  vi.stubGlobal('document', { addEventListener: () => {} });
  const input = new Input({ addEventListener: () => {} } as unknown as HTMLElement);
  /** A key on an element of this tag; true when the browser's own action of it stays. */
  const press = (tagName: string, code: string, key: string) => {
    let kept = true;
    const e = {
      code,
      key,
      target: { tagName },
      preventDefault: () => (kept = false),
    };
    for (const fn of handlers.get('keydown') ?? []) fn(e);
    return kept;
  };
  return { input, press };
}
afterEach(() => vi.unstubAllGlobals());

describe('a key on a form control', () => {
  it.each([
    ['KeyD', 'd'],
    ['KeyS', 's'],
    ['KeyU', 'u'],
    ['ArrowUp', 'ArrowUp'],
    ['ArrowDown', 'ArrowDown'],
    ['ArrowLeft', 'ArrowLeft'],
    ['ArrowRight', 'ArrowRight'],
    ['Enter', 'Enter'],
    ['Home', 'Home'],
  ])('%s on a select never changes it: the browser keeps its hands off', (code, key) => {
    expect(browserInput().press('SELECT', code, key)).toBe(false);
  });

  it('a pan key on a select still pans', () => {
    const { input, press } = browserInput();
    press('SELECT', 'KeyD', 'd');
    expect(input.isDown('KeyD')).toBe(true);
    expect(input.wasPressed('KeyD')).toBe(true);
  });

  it('a text field keeps its keys, and the game gets none', () => {
    const { input, press } = browserInput();
    expect(press('INPUT', 'KeyD', 'd')).toBe(true);
    expect(press('TEXTAREA', 'KeyD', 'd')).toBe(true);
    expect(input.isDown('KeyD')).toBe(false);
  });

  it('a key on anything else keeps its action', () => {
    expect(browserInput().press('CANVAS', 'KeyD', 'd')).toBe(true);
    expect(browserInput().press('BODY', 'ArrowDown', 'ArrowDown')).toBe(true);
  });
});

describe('a press let go inside the frame it began in', () => {
  it('keeps where the pointer stood when the button went down, whatever it did after', () => {
    const win = new Map<string, ((e: unknown) => void)[]>();
    const el = new Map<string, ((e: unknown) => void)[]>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: (e: unknown) => void) =>
        win.set(type, [...(win.get(type) ?? []), fn]),
    });
    vi.stubGlobal('document', { addEventListener: () => {} });
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) =>
        el.set(type, [...(el.get(type) ?? []), fn]),
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      focus: () => {},
    };
    const input = new Input(canvas as unknown as HTMLElement);
    const fire = (m: Map<string, ((e: unknown) => void)[]>, type: string, e: object) =>
      m.get(type)?.forEach((fn) => fn({ target: canvas, preventDefault: () => {}, ...e }));
    const at = (clientX: number, clientY: number) => ({ clientX, clientY, button: 0 });

    // one frame: move to A, press, move to B, release: the frame sees the pointer at B
    fire(win, 'mousemove', at(10, 20));
    fire(el, 'mousedown', at(10, 20));
    fire(win, 'mousemove', at(300, 400));
    fire(win, 'mouseup', at(300, 400));
    expect(input.buttonPressed.has(0)).toBe(true);
    expect(input.buttonReleased.has(0)).toBe(true);
    expect([input.mouseX, input.mouseY]).toEqual([300, 400]);
    expect(input.pressAt).toEqual({ x: 10, y: 20 });
    input.endFrame();
    expect(input.pressAt).toBeNull();
  });

  it('a press with no move before it records its own position, and so does its click', () => {
    const win = new Map<string, ((e: unknown) => void)[]>();
    const el = new Map<string, ((e: unknown) => void)[]>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: (e: unknown) => void) =>
        win.set(type, [...(win.get(type) ?? []), fn]),
    });
    vi.stubGlobal('document', { addEventListener: () => {} });
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) =>
        el.set(type, [...(el.get(type) ?? []), fn]),
      getBoundingClientRect: () => ({ left: 5, top: 7 }),
      focus: () => {},
    };
    const input = new Input(canvas as unknown as HTMLElement);
    const fire = (m: Map<string, ((e: unknown) => void)[]>, type: string, e: object) =>
      m.get(type)?.forEach((fn) => fn({ target: canvas, preventDefault: () => {}, ...e }));
    // the pointer last moved elsewhere; the press arrives with no move at all
    fire(win, 'mousemove', { clientX: 900, clientY: 800, button: 0 });
    fire(el, 'mousedown', { clientX: 105, clientY: 207, button: 0 });
    expect(input.pressAt).toEqual({ x: 100, y: 200 });
    // and a release with no move before it: the click is where the button came up
    fire(win, 'mouseup', { clientX: 305, clientY: 407, button: 0 });
    expect(input.clicks[0]).toMatchObject({ x: 300, y: 400, button: 0 });
    expect([input.mouseX, input.mouseY]).toEqual([300, 400]);
  });
});
