// Counts what the page asks of WebGL, exactly and without a GPU: the bytes of textures and buffers
// alive, bytes uploaded and draw calls. tools/perf/cdp.mjs runs it before the page's own scripts
// (`ready --gpu`), so every texture is seen from its birth. It is a plain script, no imports.
//
//   __gpu.totals()   textures, texture MB, render target MB, buffer MB alive; peak texture MB
//   __gpu.mark()     starts a window
//   __gpu.since()    draw calls, uploads and new textures since the mark, per frame drawn
//   __gpu.list(n)    the n largest textures alive

/* global window, document, requestAnimationFrame, WebGLRenderingContext, WebGL2RenderingContext */

(() => {
  if (window.__gpu) return;
  const MB = 1048576;
  const S = {
    tex: new Map(), // WebGLTexture -> { bytes, w, h, levels, mips }
    rb: new Map(),
    buf: new Map(),
    peak: 0,
    alive: 0,
    n: { draws: 0, uploads: 0, upBytes: 0, bufBytes: 0, created: 0, frames: 0, maxUp: 0 },
    frameUp: 0,
  };
  // With `window.__gpuOff` set first (`ready --gpu-off`) nothing is stored or drawn: the calls are
  // counted and dropped. The game's own main-thread time is then free of the software renderer's,
  // but the picture is empty, and the decoding of a picture at its upload is left out too.
  S.off = !!window.__gpuOff;
  const SKIP = new Set([
    'texImage2D',
    'texSubImage2D',
    'texStorage2D',
    'compressedTexImage2D',
    'generateMipmap',
    'renderbufferStorage',
    'renderbufferStorageMultisample',
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
    'clear',
    'blitFramebuffer',
    'copyTexSubImage2D',
  ]);
  // bytes of one texel by internal format; every unlisted format counts as four bytes
  const BPP = new Map([
    [0x8229, 1], // R8
    [0x1903, 1], // RED
    [0x1909, 1], // LUMINANCE
    [0x1906, 1], // ALPHA
    [0x822b, 2], // RG8
    [0x881a, 8], // RGBA16F
    [0x8814, 16], // RGBA32F
    [0x81a5, 2], // DEPTH_COMPONENT16
  ]);
  const size = (r) => {
    let b = 0;
    for (const l of r.levels.values()) b += l;
    if (r.mips) b = Math.max(b, ((r.levels.get('0:0') ?? 0) * 4) / 3);
    return b;
  };
  const set = (r) => {
    const was = r.bytes;
    r.bytes = size(r);
    S.alive += r.bytes - was;
    S.peak = Math.max(S.peak, S.alive);
  };
  const up = (bytes) => {
    S.n.uploads++;
    S.n.upBytes += bytes;
    S.frameUp += bytes;
  };
  const patch = (proto) => {
    const bound = new WeakMap(); // gl -> { unit, tex: Map(unit:target -> texture), rb, buf }
    const st = (gl) => {
      let s = bound.get(gl);
      if (!s) bound.set(gl, (s = { unit: 0x84c0, tex: new Map(), rb: null, buf: new Map() }));
      return s;
    };
    const at = (gl, target) => {
      const cube = target >= 0x8515 && target <= 0x851a;
      const s = st(gl);
      return S.tex.get(s.tex.get(`${s.unit}:${cube ? 0x8513 : target}`));
    };
    const wrap = (name, before, after) => {
      const orig = proto[name];
      if (typeof orig !== 'function') return;
      proto[name] = function (...a) {
        before?.(this, a);
        const r = S.off && SKIP.has(name) ? undefined : orig.apply(this, a);
        after?.(this, a, r);
        return r;
      };
    };
    wrap('createTexture', null, (gl, a, t) => {
      S.n.created++;
      if (t) S.tex.set(t, { bytes: 0, w: 0, h: 0, levels: new Map(), mips: false });
    });
    wrap('deleteTexture', (gl, [t]) => {
      const r = S.tex.get(t);
      if (r) S.alive -= r.bytes;
      S.tex.delete(t);
    });
    wrap('activeTexture', (gl, [u]) => void (st(gl).unit = u));
    wrap('bindTexture', (gl, [target, t]) => {
      const s = st(gl);
      s.tex.set(`${s.unit}:${target}`, t);
    });
    const level = (gl, target, lv, fmt, w, h, data) => {
      const r = at(gl, target);
      const bytes = w * h * (BPP.get(fmt) ?? 4);
      if (r) {
        r.levels.set(`${target >= 0x8515 && target <= 0x851a ? target : 0}:${lv}`, bytes);
        if (!lv) {
          r.w = w;
          r.h = h;
        }
        set(r);
      }
      if (data) up(bytes);
    };
    const wh = (o) => [
      o.videoWidth || o.naturalWidth || o.width,
      o.videoHeight || o.naturalHeight || o.height,
    ];
    wrap('texImage2D', (gl, a) => {
      if (a.length >= 9) level(gl, a[0], a[1], a[2], a[3], a[4], a[8]);
      else level(gl, a[0], a[1], a[2], ...wh(a[5]), a[5]);
    });
    wrap('texSubImage2D', (gl, a) => {
      if (a.length >= 9) up(a[4] * a[5] * 4);
      else {
        const [w, h] = wh(a[6]);
        up(w * h * 4);
      }
    });
    wrap('texStorage2D', (gl, [target, levels, fmt, w, h]) => {
      const r = at(gl, target);
      if (!r) return;
      r.w = w;
      r.h = h;
      for (let l = 0; l < levels; l++)
        r.levels.set(`0:${l}`, Math.max(1, w >> l) * Math.max(1, h >> l) * (BPP.get(fmt) ?? 4));
      set(r);
    });
    wrap('compressedTexImage2D', (gl, a) => {
      const r = at(gl, a[0]);
      const bytes = (a[6]?.byteLength ?? a[6]) || 0;
      if (r) {
        r.levels.set(`0:${a[1]}`, bytes);
        if (!a[1]) {
          r.w = a[3];
          r.h = a[4];
        }
        set(r);
      }
      up(bytes);
    });
    wrap('generateMipmap', (gl, [target]) => {
      const r = at(gl, target);
      if (!r) return;
      r.mips = true;
      set(r);
    });
    wrap('bindRenderbuffer', (gl, [, r]) => void (st(gl).rb = r));
    wrap('deleteRenderbuffer', (gl, [r]) => void S.rb.delete(r));
    wrap('renderbufferStorage', (gl, [, , w, h]) => void S.rb.set(st(gl).rb, w * h * 4));
    wrap(
      'renderbufferStorageMultisample',
      (gl, [, n, , w, h]) => void S.rb.set(st(gl).rb, w * h * 4 * Math.max(1, n)),
    );
    wrap('bindBuffer', (gl, [t, b]) => void st(gl).buf.set(t, b));
    wrap('deleteBuffer', (gl, [b]) => void S.buf.delete(b));
    wrap('bufferData', (gl, [t, d]) => {
      const n = typeof d === 'number' ? d : (d?.byteLength ?? 0);
      S.buf.set(st(gl).buf.get(t), n);
      if (typeof d !== 'number') S.n.bufBytes += n;
    });
    wrap('bufferSubData', (gl, a) => {
      const d = a[2];
      const len = a[4] ? a[4] * (d.BYTES_PER_ELEMENT ?? 1) : d.byteLength;
      S.n.bufBytes += len ?? 0;
    });
    for (const d of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
      wrap(d, () => void S.n.draws++);
  };
  if (S.off)
    for (const p of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      for (const n of ['clear', 'blitFramebuffer', 'copyTexSubImage2D']) if (p[n]) p[n] = () => {};
      p.checkFramebufferStatus = () => 0x8cd5; // FRAMEBUFFER_COMPLETE
    }
  patch(WebGLRenderingContext.prototype);
  patch(WebGL2RenderingContext.prototype);
  const frame = () => {
    S.n.frames++;
    S.n.maxUp = Math.max(S.n.maxUp, S.frameUp);
    S.frameUp = 0;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  const mb = (n) => +(n / MB).toFixed(1);
  window.__gpu = {
    totals: () => ({
      textures: S.tex.size,
      textureMB: mb(S.alive),
      peakTextureMB: mb(S.peak),
      renderbufferMB: mb(sum(S.rb)),
      bufferMB: mb(sum(S.buf)),
    }),
    mark: () => {
      for (const k of Object.keys(S.n)) S.n[k] = 0;
    },
    since: () => {
      const f = Math.max(1, S.n.frames);
      return {
        frames: S.n.frames,
        drawsPerFrame: Math.round(S.n.draws / f),
        textureUploadsPerFrame: +(S.n.uploads / f).toFixed(2),
        textureUploadMB: mb(S.n.upBytes),
        worstFrameUploadMB: mb(S.n.maxUp),
        bufferKBPerFrame: Math.round(S.n.bufBytes / f / 1024),
        texturesCreated: S.n.created,
      };
    },
    list: (n = 20) =>
      [...S.tex.values()]
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, n)
        .map((r) => `${r.w}x${r.h}${r.mips ? ' mips' : ''} ${mb(r.bytes)}`),
  };
})();
