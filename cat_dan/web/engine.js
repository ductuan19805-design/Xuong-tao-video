// Engine cắt dán báo giấy 3D (Three.js) — chuyển thể từ skill paper-collage-film cho Xưởng Kể Chuyện.
// Hỗ trợ cả khung dọc 9:16 (TikTok/Reels) và ngang 16:9 (YouTube), kèm phụ đề tiếng Việt & hiệu ứng khoanh đỏ / mảnh ghép.
import * as T from './three.module.js';
export { T };

const qp = new URLSearchParams(location.search);
export const W = +(qp.get('w') || 1080);
export const H = +(qp.get('h') || 1920);
export const N = Math.max(1, +(qp.get('n') || 6));
export const FPS = +(qp.get('fps') || 24);
export const ASPECT = W / H;
export const IS_PORTRAIT = W < H;

const R = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
R.setSize(W, H);
R.setPixelRatio(1);
R.shadowMap.enabled = true;
R.shadowMap.type = T.PCFSoftShadowMap;
R.outputColorSpace = T.SRGBColorSpace;
document.body.appendChild(R.domElement);

// Canvas xuất cuối (ghép hình 3D + phụ đề biên tập & tên kênh nếu bật)
const outCvs = document.createElement('canvas');
outCvs.width = W;
outCvs.height = H;
const outCtx = outCvs.getContext('2d', { alpha: false });

export const S = new T.Scene();
S.background = new T.Color('#1a0606');
export const cam = new T.PerspectiveCamera(IS_PORTRAIT ? 42 : 32, W / H, 0.1, 120);

const L = new T.TextureLoader();
const P = [];
const later = [];
const TX = {};

// ---------- toán học & nhịp stop-motion
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const seg = (t, a, b) => clamp((t - a) / Math.max(1e-5, b - a));
export const mix = (a, b, k) => a + (b - a) * k;
export const io = x => x * x * (3 - 2 * x);
export const out = x => 1 - Math.pow(1 - x, 3);
export const inn = x => x * x * x;
export const lin = x => x;
export const h = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export const kf = (t, ks, j = 1) => {
  if (t <= ks[0][0]) return ks[0][j];
  for (let i = 1; i < ks.length; i++) {
    if (t < ks[i][0]) {
      const a = ks[i - 1], b = ks[i], e = typeof b[b.length - 1] === 'function' ? b[b.length - 1] : io;
      return mix(a[j], b[j], e(seg(t, a[0], b[0])));
    }
  }
  return ks[ks.length - 1][j];
};
export const on2 = t => Math.floor(t * 15 + 1e-4) / 15;
export const boil = t => Math.floor(t * 7.5 + 1e-4);

// ---------- nạp texture
export const tx = (f, srgb = true) => {
  if (TX[f]) return TX[f];
  let done = false;
  const t = TX[f] = L.load('tex/' + f, () => { done = true; }, undefined, () => { done = true; console.log('MISSING tex/' + f); });
  P.push(new Promise(r => {
    const i = setInterval(() => {
      if (done || (t.image && t.image.complete)) { clearInterval(i); r(); }
    }, 20);
  }));
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
export const whenReady = f => later.push(f);
export const json = f => {
  const o = {};
  P.push(fetch('tex/' + f).then(r => r.json()).then(j => Object.assign(o, j)).catch(() => 0));
  return o;
};

const bump = tx('bump.png', false);
bump.wrapS = bump.wrapT = T.RepeatWrapping;

// ---------- giấy 3D
export function paper(t, w, hh, { side = T.DoubleSide, geo, bend = 0, rough = 0.95, bs = 0.9, patch = m => m } = {}) {
  const g = geo || new T.PlaneGeometry(w, hh, bend ? 12 : 1, bend ? 12 : 1);
  if (bend && !geo) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / w * 2, y = p.getY(i) / hh * 2;
      p.setZ(i, bend * (x * x * 0.6 + y * y * 0.5 - 0.35 * x * y));
    }
    g.computeVertexNormals();
  }
  const m = new T.Mesh(g, patch(new T.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: rough, side, bumpMap: bump, bumpScale: bs })));
  m.customDepthMaterial = patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: t, alphaTest: 0.5, side: T.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

export const card3 = (color, w, hh) => {
  const m = new T.Mesh(
    new T.PlaneGeometry(w, hh),
    new T.MeshStandardMaterial({ color, roughness: 1, bumpMap: bump, bumpScale: 1.2, side: T.DoubleSide })
  );
  m.castShadow = m.receiveShadow = true;
  return m;
};

export const put = (par, m, x, y, z, r = 0) => { m.position.set(x, y, z); m.rotation.z = r; par.add(m); return m; };
const sets = [];
export const set = (x = 0, y = 0, z = 0, from = -9, to = 999) => {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.userData = { from, to };
  S.add(g);
  sets.push(g);
  return g;
};

export const scrap = (par, f, w, x, y, z, r = 0, bend = 0.06) => {
  tx(f);
  later.push(() => {
    const t = tx(f);
    if (!t.image || !t.image.width) return;
    put(par, paper(t, w, w * t.image.height / t.image.width, { bend }), x, y, z, r);
  });
};

export const wallWithHole = (par, color, x, y, z, w, hh, hx, hy, hw, hhh) => {
  const l = x - w / 2, rr = x + w / 2, b = y - hh / 2, tp = y + hh / 2;
  const a = hx - hw / 2, c = hx + hw / 2, d = hy - hhh / 2, e = hy + hhh / 2;
  for (const [x0, x1, y0, y1] of [[l, a, b, tp], [c, rr, b, tp], [a, c, e, tp], [a, c, b, d]]) {
    if (x1 > x0 && y1 > y0) put(par, card3(color, x1 - x0, y1 - y0), (x0 + x1) / 2, (y0 + y1) / 2, z);
  }
};

// ---------- thẻ ảnh & chữ cắt báo
const items = [];
export function card(par, f, hh, x, y, z, r = 0, o = {}) {
  const it = { t: tx(f), hh, x, y, z, r, b: 0.05, kin: 'slap', in: -9, out: 999, kout: 'D', id: items.length + 1, d: 0.17, ...o };
  later.push(() => {
    const img = it.t.image;
    const ar = (img && img.width && img.height) ? img.width / img.height : 1;
    let hUse = hh, w = hh * ar;
    if (it.maxW && w > it.maxW) {
      w = it.maxW;
      hUse = w / ar;
    }
    it.w = w;
    it.hUse = hUse;
    const g = new T.PlaneGeometry(w, hUse, 12, 8);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i) / w * 2, b = p.getY(i) / hUse * 2;
      p.setZ(i, it.b * (a * a * 0.6 + b * b * 0.4 - 0.35 * a * b));
    }
    if (it.pivot === 'bottom') g.translate(0, hUse / 2, 0);
    if (it.pivot === 'left') g.translate(w / 2, 0, 0);
    g.computeVertexNormals();
    it.m = put(par, paper(it.t, w, hUse, { geo: g }), x, y, z, r);
  });
  items.push(it);
  return it;
}

// Dàn cụm chữ cắt báo tiếng Việt (tự căn giữa, tự ngắt 2 dòng nếu dài quá khổ màn hình dọc)
export function wordVi(par, meta, hh, cx, cy, z, maxW, t0, o = {}) {
  if (!meta || !meta.length) return [];
  // Chia thành các từ theo cờ gap
  const words = [];
  for (const ch of meta) {
    if (!words.length || ch.gap) words.push([ch]);
    else words[words.length - 1].push(ch);
  }
  // Gom dòng nếu tổng rộng vượt maxW
  const unitW = c => hh * (c.w / Math.max(1, c.h)) * 0.86;
  const wordW = ws => ws.reduce((s, c) => s + unitW(c), 0);
  const spaceW = hh * 0.34;
  const rows = [];
  let cur = [], curW = 0;
  for (const ws of words) {
    const ww = wordW(ws);
    if (cur.length && curW + spaceW + ww > maxW) {
      rows.push(cur);
      cur = [ws];
      curW = ww;
    } else {
      cur.push(ws);
      curW += (cur.length > 1 ? spaceW : 0) + ww;
    }
  }
  if (cur.length) rows.push(cur);
  // Nếu dòng nào vẫn dài hơn maxW thì thu nhỏ tỉ lệ cả khối
  let widest = 0;
  for (const row of rows) {
    const rw = row.reduce((s, ws, idx) => s + wordW(ws) + (idx ? spaceW : 0), 0);
    if (rw > widest) widest = rw;
  }
  const sc = widest > maxW ? (maxW / widest) : 1;
  const hFinal = hh * sc;
  const spFinal = spaceW * sc;
  const rowGap = hFinal * 1.05;
  const outCards = [];
  let seq = 0;
  rows.forEach((row, ri) => {
    const rw = row.reduce((s, ws, idx) => s + ws.reduce((a, c) => a + hFinal * (c.w / Math.max(1, c.h)) * 0.86, 0) + (idx ? spFinal : 0), 0);
    let x = cx - rw / 2;
    const yRow = cy + ((rows.length - 1) / 2 - ri) * rowGap;
    row.forEach((ws, wi) => {
      if (wi > 0) x += spFinal;
      ws.forEach(c => {
        const cw = hFinal * (c.w / Math.max(1, c.h)) * 0.86;
        const px = x + cw / 2;
        const py = yRow + (h(seq + 40) - 0.5) * hFinal * 0.14;
        const rz = (h(seq + 50) - 0.5) * 0.22;
        outCards.push(card(par, c.file, hFinal, px, py, z + seq * 0.018, rz, {
          in: t0 + seq * (o.st || 0.055),
          d: 0.15,
          ...o
        }));
        x += cw;
        seq++;
      });
    });
  });
  return outCards;
}

function poseCards(s, w) {
  for (const it of items) {
    const m = it.m;
    if (!m) continue;
    const k = seg(s, it.in, it.in + it.d);
    const o = seg(s, it.out, it.out + (it.od || 0.42));
    const e = out(k);
    const g = inn(o);
    m.visible = (it.kin === 'none' || k > 0) && o < 1;
    if (!m.visible) continue;
    let x = it.x, y = it.y, z = it.z, r = it.r + (h(it.id * 5 + w * 11) - 0.5) * 0.012, rx = 0, ry = 0, sc = 1;
    if (it.kin === 'slap') {
      z += (1 - e) * 3;
      sc = mix(1.42, 1, e);
      r += (1 - e) * (it.id % 2 ? 0.55 : -0.55);
      rx = (1 - e) * 0.45;
    } else if (it.kin === 'up') y -= (1 - e) * 5;
    else if (it.kin === 'left') { x -= (1 - e) * 6.5; r += (1 - e) * 0.2; }
    else if (it.kin === 'right') { x += (1 - e) * 6.5; r -= (1 - e) * 0.2; }
    else if (it.kin === 'fold') {
      const b = 1 - e + (k < 1 ? 0 : 0.09 * Math.exp(-(s - it.in - it.d) * 9) * Math.cos((s - it.in - it.d) * 26));
      if (it.pivot === 'left') ry = -1.5 * b;
      else rx = 1.5 * b;
    }
    if (g > 0) {
      if (it.kout === 'L') { x -= 8 * g; r += 0.25 * g; }
      if (it.kout === 'R') { x += 8 * g; r -= 0.25 * g; }
      if (it.kout === 'U') { y += 8 * g; rx = -0.5 * g; }
      if (it.kout === 'D') y -= 6 * g;
      if (it.kout === 'fly') { x -= 4.2 * g; y += 1.1 * g; z += 1.5 * g; r += 1.3 * g * (it.id % 2 ? 1 : -0.6); }
    }
    let fx = it.flip ? -1 : 1;
    if (it.turn) fx *= Math.cos(Math.PI * io(seg(s, it.turn, it.turn + 0.24))) || 0.01;
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, r);
    m.scale.set(sc * fx, sc, sc);
    if (it.live) it.live(m, s, w);
  }
}

// ---------- đám đông đứng xem quay lưng
const crowds = [];
export function crowd(par, rows, { enter = -9, leave = 999 } = {}) {
  const c = { list: [], enter, leave };
  for (const r of rows) for (const n of r.n) tx('people/' + n + '.png');
  later.push(() => rows.forEach((r, ri) => [...r.n].forEach((n, i) => {
    const t = tx('people/' + n + '.png');
    const im = t.image;
    if (!im || !im.width) return;
    const id = ri * 20 + i;
    const hh = r.h * (0.94 + 0.1 * h(id));
    const w = hh * im.width / im.height;
    const g = new T.PlaneGeometry(w, hh, 8, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, -0.09 * Math.pow(p.getX(k) / w * 2, 2));
    g.computeVertexNormals();
    g.translate(0, -hh / 2, 0);
    const m = paper(t, 0, 0, { geo: g });
    m.scale.x = h(id + 9) > 0.5 ? 1 : -1;
    const x = (i - (r.n.length - 1) / 2) * r.dx + (h(id + 3) - 0.5) * (r.dx * 0.32);
    put(par, m, x, r.y + (h(id + 5) - 0.5) * 0.22, r.z + (h(id + 7) - 0.5) * 0.38);
    c.list.push({ m, x, y: m.position.y, id, ri, n });
  })));
  crowds.push(c);
  return c;
}

function poseCrowds(s, w) {
  for (const C of crowds) {
    for (const c of C.list) {
      const up = C.enter + h(c.id + 70) * 0.45;
      const d = s >= C.leave
        ? inn(seg(s, C.leave + h(c.id + 70) * 0.14 + (1 - c.ri) * 0.04, C.leave + 0.38 + h(c.id + 70) * 0.14))
        : 1 - out(seg(s, up, up + 0.36));
      const q = (s + h(c.id + 95) * 9) % 2.6;
      const see = q < 0.62 ? 0.09 * Math.sin(q / 0.62 * Math.PI) : 0;
      const ln = 0.035 * Math.sin(s * 2.1 + c.id * 1.9);
      c.m.position.set(c.x + ln * 1.4, c.y + (h(c.id + w * 13) - 0.5) * 0.02 - d * 4.8 + see, c.m.position.z);
      c.m.rotation.set(-d * 0.5, 0, (h(c.id * 3 + w * 7) - 0.5) * 0.028 + (h(c.id + 31) - 0.5) * 0.09 + d * (h(c.id) - 0.5) * 0.8 + ln);
      c.m.visible = d < 1;
    }
  }
}

// ---------- bàn tay xé chủ thể chính khỏi tường
const tears = [];
export function tear(par, pre, w, hh, x, y, z, { at, hand = null, grip = [0.13, 0.32], handH = 2.25, tip = [0.035, 0.306], bits = 42, startTorn = false } = {}) {
  const G = new T.Vector2(0.5, 0.866).normalize();
  const uF = { value: -99 };
  const uHole = { value: tx(pre + 'hole.png') };
  const g0 = new T.Group();
  g0.position.set(x, y, z);
  par.add(g0);
  const patch = mode => m => {
    m.onBeforeCompile = s => {
      s.uniforms.uF = uF;
      s.uniforms.uHole = uHole;
      s.fragmentShader = 'uniform float uF;uniform sampler2D uHole;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float sA=dot((vMapUv-.5)*vec2(${w.toFixed(4)},${hh.toFixed(4)}),vec2(${G.x},${G.y}));
        ${mode === 1 ? 'if(sA>uF){vec4 hc=texture2D(uHole,vMapUv);diffuseColor=vec4(hc.rgb,hc.a);}' : 'if(sA<uF-.004)discard;'}`);
    };
    m.customProgramCacheKey = () => `t${mode}_${w.toFixed(3)}_${hh.toFixed(3)}`;
    return m;
  };
  const geo = new T.PlaneGeometry(w, hh, 96, 140);
  const basePos = geo.attributes.position.array.slice();
  const piece = new T.Group();
  const k = hh / 3.2;
  tx(pre + 'full.png');
  tx(pre + 'piece.png');
  tx(pre + 'back.png');
  if (hand) tx(hand);
  const bs = [];
  const o = { group: g0, piece, uF };

  later.push(() => {
    put(g0, paper(tx(pre + 'full.png'), w, hh, { patch: patch(1) }), 0, 0, 0);
    piece.add(
      paper(tx(pre + 'piece.png'), 0, 0, { geo, side: T.FrontSide, patch: patch(2) }),
      paper(tx(pre + 'back.png'), 0, 0, { geo, side: T.BackSide, bs: 1.6, patch: patch(2) })
    );
    g0.add(piece);
    if (hand) {
      const t = tx(hand);
      if (t.image && t.image.width) {
        const H_ = handH * k, w_ = H_ * t.image.width / t.image.height;
        const g = new T.PlaneGeometry(w_, H_, 6, 6);
        g.translate(w_ / 2 - tip[0] * w_, -H_ / 2 + tip[1] * H_, 0);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, 0.12 * p.getX(i));
        g.computeVertexNormals();
        o.hand = put(g0, paper(t, 0, 0, { geo: g }), 0, 0, 0);
        o.hand.scale.x = -1;
      }
    }
    const bm = new T.MeshStandardMaterial({ color: '#f1eadb', side: T.DoubleSide, roughness: 1 });
    for (let i = 0; i < bits; i++) {
      const g = new T.BufferGeometry(), a = 0.018 + 0.048 * Math.pow(h(i + 200), 2), v = [];
      for (let q = 0; q < 5; q++) {
        const u = q / 5 * 6.283, r = a * (0.5 + h(i * 7 + q));
        v.push(Math.cos(u) * r, Math.sin(u) * r * 0.6, 0);
      }
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]);
      g.computeVertexNormals();
      const m = new T.Mesh(g, bm);
      m.castShadow = true;
      g0.add(m);
      bs.push(m);
    }
  });

  const pt = (X, Y, f, r, tm, wob) => {
    const s = X * G.x + Y * G.y, c = -X * G.y + Y * G.x;
    const rr = r * (1 + 0.22 * c + 0.12 * Math.sin(c * 3 + wob));
    const q = s - f - 0.10 * Math.sin(c * 2.1 + wob * 0.7);
    let s2 = s, zz = 0;
    if (q > 0) {
      const a = q / rr;
      if (a < tm) { s2 = s - q + rr * Math.sin(a); zz = rr * (1 - Math.cos(a)); }
      else { const e = q - tm * rr; s2 = s - q + rr * Math.sin(tm) + e * Math.cos(tm); zz = rr * (1 - Math.cos(tm)) + e * Math.sin(tm); }
      zz += 0.035 * Math.sin(s * 7 + wob) * clamp(q);
    }
    return [s2 * G.x - c * G.y, s2 * G.y + c * G.x, zz + 0.004];
  };
  const curl = (f, r, tm, wob) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, ...pt(basePos[i * 3], basePos[i * 3 + 1], f, r, tm, wob));
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  const TF = [[0, 1.75 * k], [0.14, 0.74 * k, out], [0.30, 0.68 * k], [0.44, 0.05 * k, out], [0.54, 0], [0.72, -0.9 * k, out], [0.78, -0.95 * k], [1.0, -2.25 * k, inn]].map(q => [q[0] + at, ...q.slice(1)]);

  o.pose = (s, wb) => {
    piece.visible = false;
    piece.position.set(0, 0, 0);
    piece.rotation.set(0, 0, 0);
    if (o.hand) o.hand.visible = false;
    if (startTorn) {
      uF.value = -99;
      bs.forEach(m => { m.visible = false; });
      return;
    }
    if (s < at - 0.22) uF.value = 99;
    else {
      const f = kf(s, TF);
      uF.value = s < at ? 99 : s > at + 1 ? -99 : f;
      const fly = seg(s, at + 0.92, at + 1.67), op = io(clamp(fly * 1.9)), e = fly * fly * fly;
      const r = mix(0.24, 0.75, op) * k, tm = mix(2.25, 0.42, op);
      if (s >= at && fly < 1) {
        piece.visible = true;
        curl(f, r, tm, wb * 1.3);
        piece.position.set(-0.2 * op - 5.4 * e, 0.35 * op + 1.6 * e, 1.5 * op + 2.2 * e);
        piece.rotation.set(-0.15 * op, 0.3 * op - 0.5 * e, -0.12 * op + 0.8 * e);
      }
      if (o.hand) {
        const hi = out(seg(s, at - 0.22, at - 0.02)), ho = inn(seg(s, at + 0.94, at + 1.26));
        const gx = grip[0] * w, gy = grip[1] * hh;
        const g = s < at ? [gx, gy, 0.03] : pt(gx, gy, f, r, tm, wb * 1.3);
        o.hand.visible = ho < 1 && hi > 0;
        o.hand.position.set(g[0] - (1 - hi) * 3.4 - ho * 4, g[1] - (1 - hi) * 3.6 - ho * 3.4, g[2] + 0.10 + ho);
        o.hand.rotation.z = 0.10 + (s > at && wb % 2 ? 0.03 : 0);
      }
    }
    bs.forEach((m, i) => {
      const b = at + 0.06 + h(i + 400) * 0.9, a = s - b;
      m.visible = a > 0 && a < 1.6;
      if (!m.visible) return;
      const f = kf(b, TF), c = (h(i + 410) - 0.5) * 1.7 * k;
      const x0 = f * G.x - c * G.y, y0 = f * G.y + c * G.x;
      m.position.set(x0 + (h(i + 420) - 0.45) * 1.8 * a, y0 + h(i + 430) * 1.5 * a - 2.3 * a * a, 0.25 + h(i + 440) * 1.9 * a);
      m.rotation.set(a * 9 * h(i + 450), a * 8 * h(i + 460), a * 5);
    });
  };

  o.back = (s, t0, t1) => {
    const kk = seg(s, t0, t1), e = kk * kk;
    if (kk <= 0) return;
    uF.value = -99;
    piece.visible = true;
    curl(99, 0.4, 2, 0);
    piece.position.set(mix(1.8, 0, e), mix(3.4, 0, e), mix(4.6, 0.012, e));
    piece.rotation.set(mix(-0.5, 0, e), mix(0.5, 0, e), mix(0.5, 0, e));
  };
  tears.push(o);
  return o;
}

// ---------- mảnh ghép Voronoi bay vào tự ráp thành ảnh
const shardGroups = [];
export function shardsSet(par, pre, maxH, maxW, cx, cy, z, t0, outT) {
  const meta = json(pre + '.json');
  const sg = { list: [], t0, outT, z };
  later.push(() => {
    const boxes = meta.boxes || [];
    if (!boxes.length || !meta.w || !meta.h) return;
    const k = Math.min(maxH / meta.h, maxW / meta.w);
    boxes.forEach((b, i) => {
      const f = `${pre}${i}.png`;
      const t = tx(f);
      const w = (b[2] - b[0]) * k, hh = (b[3] - b[1]) * k;
      const x = cx + ((b[0] + b[2]) / 2 - meta.w / 2) * k;
      const y = cy + (meta.h / 2 - (b[1] + b[3]) / 2) * k;
      const m = put(par, paper(t, w, hh, { bend: 0.03 }), x, y, z);
      sg.list.push({ m, x, y, i, tIn: t0 + i * 0.065 });
    });
  });
  // Nạp sẵn các texture shard từ 0..11 nếu tồn tại dựa vào lúc gọi (director biết số mảnh)
  shardGroups.push(sg);
  return sg;
}

function poseShards(s) {
  for (const sg of shardGroups) {
    const tLock = sg.t0 + sg.list.length * 0.065 + 0.16;
    for (const c of sg.list) {
      const e = out(seg(s, c.tIn, c.tIn + 0.24));
      const fl = io(seg(s, tLock, tLock + 0.16));
      const g = inn(seg(s, sg.outT + 0.02 * c.i, sg.outT + 0.42));
      const a = c.i * 2.4;
      c.m.visible = s >= c.tIn && g < 1;
      if (!c.m.visible) continue;
      c.m.position.set(
        c.x * (1 + 0.07 * (1 - fl)) + (1 - e) * Math.cos(a) * 4.6 + (c.x < 0 ? -8 : 8) * g,
        c.y * (1 + 0.07 * (1 - fl)) + (1 - e) * Math.sin(a) * 3.8,
        sg.z + (1 - fl) * (0.14 + 0.5 * h(c.i + 5)) + c.i * 0.012 + (1 - e) * 1.8
      );
      c.m.rotation.set(
        (1 - fl) * (h(c.i + 2) - 0.5) * 0.32,
        (1 - fl) * (h(c.i + 3) - 0.5) * 0.45,
        (1 - e) * 1.9 * (c.i % 2 ? 1 : -1) + (1 - fl) * (h(c.i) - 0.5) * 0.28 + (c.i % 2 ? -0.55 : 0.55) * g
      );
    }
  }
}

// ---------- vòng khoanh mực đỏ vẽ tay 3D
const rings = [];
export function redRing(par, x, y, z, rx, ry, t0, t1, outT = 999) {
  const n = 120, v = [], ix = [];
  for (let i = 0; i <= n; i++) {
    const a = 2.0 - i / n * 7.0;
    const rr = 1 + 0.022 * Math.sin(a * 2) + i / n * 0.05;
    const w = 0.026 + 0.011 * Math.sin(i * 0.7);
    for (const s of [-1, 1]) v.push(Math.cos(a) * (rx * rr + s * w), Math.sin(a) * (ry * rr + s * w), 0);
    if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#c41a18', side: T.DoubleSide }));
  m.position.set(x, y, z);
  par.add(m);
  const o = { m, y, n, t0, t1, outT };
  rings.push(o);
  return o;
}

function poseRings(s) {
  for (const r of rings) {
    const k = seg(s, r.t0, r.t1);
    r.m.visible = k > 0 && s < r.outT + 0.45;
    if (!r.m.visible) continue;
    r.m.geometry.setDrawRange(0, Math.floor(r.n * k) * 6);
    r.m.position.y = r.y + 8 * inn(seg(s, r.outT, r.outT + 0.42));
  }
}

// ---------- ánh sáng
const hemi = new T.HemisphereLight('#fff6e6', '#6a5a50', 1.05);
S.add(hemi);
const sun = new T.DirectionalLight('#fff0d8', 3);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 30 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.012;
S.add(sun, sun.target);
export const light = { sun: 3, fill: 1.05, x: -4.2, flash: 0, color: '#fff0d8' };

// ---------- tích lũy mẫu ống kính / xóa phông / làm mịn chuyển động
const gl = R.getContext();
const hasFloat = !!gl.getExtension('EXT_color_buffer_float');
const hasHalf = hasFloat || !!gl.getExtension('EXT_color_buffer_half_float');
const mk = ty => new T.WebGLRenderTarget(W, H, { type: ty, samples: 0, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
const one = mk(hasHalf ? T.HalfFloatType : T.UnsignedByteType);
const acc = mk(hasFloat ? T.FloatType : (hasHalf ? T.HalfFloatType : T.UnsignedByteType));
acc.depthBuffer = false;
const q = new T.Mesh(new T.PlaneGeometry(2, 2));
const qs = new T.Scene();
const qc = new T.Camera();
qs.add(q);
const VS = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
const add = new T.ShaderMaterial({
  uniforms: { t: { value: one.texture }, k: { value: 1 / N } },
  vertexShader: VS,
  fragmentShader: 'varying vec2 u;uniform sampler2D t;uniform float k;void main(){gl_FragColor=vec4(texture2D(t,u).rgb*k,1.);}',
  blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, depthTest: false, depthWrite: false, toneMapped: false
});
const fin = new T.ShaderMaterial({
  uniforms: { t: { value: acc.texture }, s: { value: 0 }, fl: { value: 0 } },
  vertexShader: VS,
  fragmentShader: `varying vec2 u;uniform sampler2D t;uniform float s;uniform float fl;
    float r(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec3 c=texture2D(t,u).rgb;
      c=c*1.02;
      c=mix(c,smoothstep(0.,1.,c),.25);
      vec2 d=(u-.5)*vec2(1.,.8);
      c*=1.-dot(d,d)*.92;
      c=mix(c,vec3(1.,.98,.93),fl*.62);
      c=pow(max(c,0.),vec3(1./2.2));
      c+=(r(u*1000.+s)-.5)*.026;
      gl_FragColor=vec4(c,1.);
    }`,
  depthTest: false, toneMapped: false
});
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

// ---------- vẽ lớp phụ đề biên tập & tên kênh (tùy chọn)
function wrapLines(ctx, text, maxW) {
  const ws = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  const lines = [];
  let cur = ws[0];
  for (let i = 1; i < ws.length; i++) {
    const nxt = cur + ' ' + ws[i];
    if (ctx.measureText(nxt).width <= maxW) cur = nxt;
    else { lines.push(cur); cur = ws[i]; }
  }
  lines.push(cur);
  return lines;
}

function drawOverlay(t, subs, kenh) {
  outCtx.drawImage(R.domElement, 0, 0);
  if (kenh) {
    outCtx.save();
    const fs = Math.round(W * (IS_PORTRAIT ? 0.025 : 0.015));
    outCtx.font = `700 ${fs}px "CDChu", "Montserrat", sans-serif`;
    outCtx.fillStyle = 'rgba(246,238,224,0.62)';
    outCtx.textAlign = 'right';
    outCtx.textBaseline = 'top';
    outCtx.fillText(kenh, W - Math.round(W * 0.04), Math.round(H * 0.028));
    outCtx.restore();
  }
  if (!subs || !subs.length) return;
  const active = subs.find(s => t >= s.t0 && t <= s.t1);
  if (!active || !active.text) return;
  outCtx.save();
  let fs = Math.round(IS_PORTRAIT ? W * 0.040 : H * 0.041);
  const maxW = Math.round(W * (IS_PORTRAIT ? 0.86 : 0.74));
  outCtx.font = `800 ${fs}px "CDChu", "Montserrat", sans-serif`;
  let lines = wrapLines(outCtx, active.text, maxW);
  if (lines.length > 2) {
    fs = Math.round(fs * 0.86);
    outCtx.font = `800 ${fs}px "CDChu", "Montserrat", sans-serif`;
    lines = wrapLines(outCtx, active.text, maxW);
  }
  outCtx.textAlign = 'center';
  outCtx.textBaseline = 'middle';
  const lh = Math.round(fs * 1.32);
  const padX = Math.round(fs * 0.56), padY = Math.round(fs * 0.32);
  const baseY = Math.round(H * (IS_PORTRAIT ? 0.815 : 0.885));
  const startY = baseY - ((lines.length - 1) * lh) / 2;

  // Vẽ dải giấy đen-kem kiểu báo cắt cho từng dòng phụ đề
  lines.forEach((ln, idx) => {
    const tw = outCtx.measureText(ln).width;
    const y = startY + idx * lh;
    const rx = (W - tw) / 2 - padX;
    const ry = y - lh / 2 - padY * 0.15;
    const rw = tw + padX * 2;
    const rh = lh + padY * 0.3;
    outCtx.fillStyle = 'rgba(20, 16, 14, 0.84)';
    outCtx.fillRect(rx, ry, rw, rh);
    // Viền chỉ đỏ nhỏ bên trái dải chữ đầu
    if (idx === 0) {
      outCtx.fillStyle = '#c41a18';
      outCtx.fillRect(rx, ry, Math.max(5, Math.round(fs * 0.15)), rh);
    }
    outCtx.fillStyle = '#f7efe0';
    outCtx.fillText(ln, W / 2, y);
  });
  outCtx.restore();
}

export function film({ camera: K, hits = [], pose = () => 0, light: lf = () => 0, sharp = [], subs = [], kenh = '' }) {
  const cL = new T.Vector3();
  const at = (t, o) => {
    let k = 0;
    for (const [a, b] of hits) if (t >= a) k += b * Math.exp(-(t - a) * 10);
    for (const it of items) {
      if (it.kin === 'slap' && it.hh < 1.3) {
        const d = t - it.in - it.d;
        if (d >= 0 && d < 0.5) k += 0.011 * Math.exp(-d * 16);
      }
    }
    o.set(kf(t, K, 1) + k * Math.sin(t * 91), kf(t, K, 2) + k * Math.sin(t * 117 + 1), kf(t, K, 3));
    const d = kf(t, K, 6);
    cL.set(kf(t, K, 4), kf(t, K, 5), o.z - d);
    return d;
  };

  window.renderAt = t => {
    const s = on2(t), w = boil(t);
    for (const g of sets) g.visible = s >= g.userData.from && s < g.userData.to;
    poseCards(s, w);
    poseCrowds(s, w);
    poseShards(s);
    poseRings(s);
    for (const x of tears) x.pose(s, w);
    pose(s, w, t);

    Object.assign(light, { sun: 3, fill: 1.05, x: -4.2 + Math.sin(t * 0.2) * 0.6, flash: 0, color: '#fff0d8' });
    lf(t);
    sun.intensity = light.sun;
    hemi.intensity = light.fill;
    sun.color.set(light.color);

    R.setRenderTarget(acc);
    R.setClearColor(0, 0);
    R.clear();
    const pos = new T.Vector3(), rt = new T.Vector3(), up = new T.Vector3(), bk = new T.Vector3();
    const sh = sharp.some(([a, b]) => t > a && t < b) ? 0.16 : 0.45;
    for (let i = 0; i < N; i++) {
      const fd = at(t + ((i + 0.5) / N - 0.5) * sh / FPS, pos);
      cam.position.copy(pos);
      cam.lookAt(cL);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      cam.matrixWorld.extractBasis(rt, up, bk);
      const a = halton(i + 1, 2) * 6.2832;
      const ra = Math.sqrt(halton(i + 1, 3)) * 0.048 * Math.min(1, fd / 7);
      const dx = Math.cos(a) * ra, dy = Math.sin(a) * ra;
      cam.position.addScaledVector(rt, dx).addScaledVector(up, dy);
      const e = cam.projectionMatrix.elements;
      e[8] += -e[0] * dx / fd + (halton(i + 1, 5) - 0.5) * 2 / W;
      e[9] += -e[5] * dy / fd + (halton(i + 1, 7) - 0.5) * 2 / H;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      cam.updateMatrixWorld();

      const la = halton(i + 1, 3) * 6.2832, lr = Math.sqrt(halton(i + 1, 2)) * 0.5;
      const tz = pos.z - fd;
      sun.target.position.set(pos.x, 0, tz);
      sun.position.set(pos.x + light.x + Math.cos(la) * lr, 5.2 + Math.sin(la) * lr, tz + 9.5);

      R.setRenderTarget(one);
      R.setClearColor('#1a0606', 1);
      R.clear();
      R.render(S, cam);
      R.autoClear = false;
      q.material = add;
      R.setRenderTarget(acc);
      R.render(qs, qc);
      R.autoClear = true;
    }
    fin.uniforms.fl.value = light.flash;
    fin.uniforms.s.value = Math.floor(t * 15);
    q.material = fin;
    R.setRenderTarget(null);
    R.render(qs, qc);
    drawOverlay(t, subs, kenh);
  };

  window.grabFrame = (t, qual = 0.94) => {
    window.renderAt(t);
    return outCvs.toDataURL('image/jpeg', qual);
  };

  const go = async () => {
    try { await document.fonts.ready; } catch {}
    let n = -1;
    while (n !== P.length) {
      n = P.length;
      await Promise.all(P);
    }
    later.forEach(f => f());
    window.renderAt(0);
    window.ready = true;
  };
  go().catch(e => { console.log('INIT ' + (e && e.stack || e)); window.initError = String(e); });
}
