// node cmp.cjs <game checkout> <dirA> <dirA again> <dirB>: how much each picture differs. Draws changed pictures side by
// side into <dirB>/diff (develop, pull request, changed pixels in red).
const path = require('path');
const fs = require('fs');
const [repo, A, A2, B] = process.argv.slice(2);
const { PNG } = require(require.resolve('pngjs', { paths: [path.resolve(repo)] }));
const read = (d, f) => (fs.existsSync(path.join(d, f)) ? PNG.sync.read(fs.readFileSync(path.join(d, f))) : null);
const diff = (a, b) => {
  if (!b) return { text: 'MISSING', k: -1, hit: [] };
  let k = 0, mx = 0, box = [1e9, 1e9, 0, 0];
  const hit = [];
  for (let i = 0; i < a.data.length; i += 4) {
    const m = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (!m) continue;
    k++; mx = Math.max(mx, m); hit.push(i);
    const x = (i / 4) % a.width, y = (i / 4 / a.width) | 0;
    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  }
  return { text: k ? `${k} px, max ${mx}, box ${box}` : 'same', k, hit };
};
fs.rmSync(path.join(B, 'diff'), { recursive: true, force: true });
fs.mkdirSync(path.join(B, 'diff'), { recursive: true });
for (const f of fs.readdirSync(A).filter((f) => f.endsWith('.png')).sort()) {
  const a = read(A, f), b = read(B, f);
  const colours = new Set();
  for (let i = 0; i < a.data.length && colours.size < 20; i += 4 * 997) colours.add(a.data.readUInt32BE(i));
  const ctl = diff(a, read(A2, f)), d = diff(a, b);
  console.log(`${f.padEnd(22)} ${colours.size < 20 ? 'BLANK? ' : ''}develop twice: ${ctl.text} | develop to pull request: ${d.text}`);
  if (d.k <= 0) continue;
  const o = new PNG({ width: a.width * 3, height: a.height });
  PNG.bitblt(a, o, 0, 0, a.width, a.height, 0, 0);
  PNG.bitblt(b, o, 0, 0, a.width, a.height, a.width, 0);
  const red = new PNG({ width: a.width, height: a.height });
  for (let i = 0; i < a.data.length; i += 4) { const g = (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 9; red.data[i] = red.data[i + 1] = red.data[i + 2] = g; red.data[i + 3] = 255; }
  for (const i of d.hit) { red.data[i] = 255; red.data[i + 1] = red.data[i + 2] = 0; }
  PNG.bitblt(red, o, 0, 0, a.width, a.height, a.width * 2, 0);
  fs.writeFileSync(path.join(B, 'diff', f), PNG.sync.write(o));
  // a few changed pixels vanish when the whole picture is scaled down to be looked at: up to four 240x160 spots of the
  // same three pictures, four times as large, one under the other. Spots are ranked by the sum of the channel steps, so
  // a few strong pixels (a moved coupling) are not crowded out by many faint ones (water)
  const cells = new Map();
  for (const i of d.hit) {
    const x = (i / 4) % a.width, y = (i / 4 / a.width) | 0;
    const k = `${(x / 80) | 0},${(y / 80) | 0}`;
    const m = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    cells.set(k, (cells.get(k) ?? 0) + m * m);
  }
  const spots = [];
  for (const [k] of [...cells].sort((p, q) => q[1] - p[1])) {
    const [cx, cy] = k.split(',').map(Number);
    if (spots.every(([x, y]) => Math.abs(x - cx) > 3 || Math.abs(y - cy) > 2)) spots.push([cx, cy]);
    if (spots.length === 4) break;
  }
  const W = 240, H = 160, S = 4;
  const z = new PNG({ width: W * S * 3, height: (H * S + 8) * spots.length });
  z.data.fill(255);
  spots.forEach(([cx, cy], n) => {
    const x0 = Math.max(0, Math.min(a.width - W, cx * 80 + 40 - W / 2));
    const y0 = Math.max(0, Math.min(a.height - H, cy * 80 + 40 - H / 2));
    for (let y = 0; y < H * S; y++)
      for (let x = 0; x < W * S * 3; x++) {
        const from = (((y0 + ((y / S) | 0)) * o.width) + ((x / S / W) | 0) * a.width + x0 + (((x / S) | 0) % W)) * 4;
        o.data.copy(z.data, ((n * (H * S + 8) + y) * z.width + x) * 4, from, from + 4);
      }
  });
  fs.writeFileSync(path.join(B, 'diff', f.replace('.png', '.zoom.png')), PNG.sync.write(z));
}
