// Đạo diễn phim Cắt dán 3D: đọc du_lieu.json (kịch bản + giờ đọc thực + danh sách ảnh đã cắt giấy)
// và dựng toàn bộ không gian 3D liền mạch với một cú máy xuyên suốt từ đầu đến cuối.
import {
  T, IS_PORTRAIT, set, put, paper, card3, scrap, card, wordVi, crowd, tear,
  shardsSet, redRing, film, light, whenReady, tx, seg, io, out, inn, mix, h, wallWithHole
} from './engine.js';

async function main() {
  const res = await fetch('du_lieu.json');
  const D = await res.json();
  const P = IS_PORTRAIT;
  const scenes = D.canh || [];
  const heroRatio = (D.hero_w || 2.15) / 3.2;
  const HERO_H = P ? 2.72 : 3.15;
  const HERO_W = Math.min(P ? 2.55 : 3.6, HERO_H * heroRatio);
  const VW = P ? 3.85 : 8.1;   // vùng nhìn rộng an toàn tại mặt phẳng z = 0 của mỗi cảnh
  const CAM_D = P ? 9.2 : 8.2; // khoảng cách camera chuẩn

  const K = [];      // keyframes camera: [t, x, y, z, lookX, lookY, focusDist, ease?]
  const hits = [];   // cú rung máy khi chữ/ảnh đập xuống
  const poseFns = [];
  const lightFns = [];
  const STEP_Z = 12.0;

  // Băng dính giấy dán 4 góc ảnh chính
  const tapeMat = new T.MeshStandardMaterial({ color: '#e2cf9a', transparent: true, opacity: 0.62, roughness: 0.55 });
  const addTape = (par, w, hh, cx, cy, z) => {
    const dx = w * 0.48, dy = hh * 0.48;
    for (const [ox, oy, rz] of [[-dx, dy, 0.72], [dx, dy, -0.7], [-dx, -dy, -0.75], [dx, -dy, 0.72]]) {
      const m = new T.Mesh(new T.PlaneGeometry(0.55, 0.17), tapeMat);
      m.receiveShadow = true;
      put(par, m, cx + ox, cy + oy, z, rz);
    }
  };

  scenes.forEach((sc, idx) => {
    const Z = -idx * STEP_Z;
    const t0 = sc.t0;
    const t1 = sc.t1;
    const dur = Math.max(2.0, t1 - t0);
    const isLast = idx === scenes.length - 1;
    const nextZ = -(idx + 1) * STEP_Z;
    const diveStart = isLast ? t1 + 10 : Math.max(t0 + dur * 0.74, t1 - 0.85);
    const G = set(0, 0, Z, t0 - 1.4, isLast ? t1 + 5 : t1 + 0.9);

    const kieu = sc.kieu || (idx === 0 ? 'tuong_xe' : 'gap_noi');
    const kwTop = sc.nam_meta || [];
    const kwMain = sc.chu_meta || [];
    const cyHero = P ? 0.25 : 0.0;

    if (kieu === 'tuong_xe') {
      // ===== CẢNH 1 ĐẶC TRƯNG: BỨC TƯỜNG XÉ CHỦ THỂ =====
      let rbMesh = null;
      whenReady(() => { rbMesh = put(G, paper(tx('redbg.jpg'), 10, 10), 0, 0, -0.58); });
      wallWithHole(G, '#1b1817', 0, 0, -0.05, 24, 16, 0, cyHero, HERO_W * 0.95, HERO_H * 0.96);

      // Các mẩu báo xé trang trí khung tường
      if (P) {
        scrap(G, 'red.png', 2.4, -1.65, 2.35, 0.07, -0.09);
        scrap(G, 'cream.png', 2.2, 1.72, 2.05, 0.09, 0.08);
        scrap(G, 'red.png', 2.3, 1.65, -2.05, 0.11, 0.11);
        scrap(G, 'cream.png', 2.1, -1.62, -1.95, 0.10, -0.06);
        scrap(G, 'black.png', 1.8, -1.95, 0.2, 0.06, 0.18);
      } else {
        scrap(G, 'red.png', 3.4, -3.3, 1.5, 0.07, -0.08);
        scrap(G, 'cream.png', 2.8, 3.4, 1.2, 0.09, 0.07);
        scrap(G, 'red.png', 3.0, 3.2, -1.6, 0.12, 0.1);
        scrap(G, 'cream.png', 2.6, -3.4, -1.2, 0.1, 0.05);
      }
      if (sc.scrap_file) {
        scrap(G, sc.scrap_file, P ? 1.85 : 2.6, P ? -1.45 : -3.1, P ? -1.35 : -0.9, 0.16, -0.07, 0.08);
      }
      addTape(G, HERO_W, HERO_H, 0, cyHero, 0.045);

      const tTear = sc.t_tear != null ? sc.t_tear : (t0 + dur * 0.44);
      if (sc.dam_dong !== false) {
        const rows = P
          ? [{ z: 1.55, y: -1.65, h: 2.05, n: 'RMBLCFJ', dx: 0.56 }, { z: 2.45, y: -2.18, h: 2.18, n: 'SHPOKG', dx: 0.62 }]
          : [{ z: 1.7, y: -0.62, h: 2.5, n: 'RMBIDLCQFNJAO', dx: 0.88 }, { z: 2.8, y: -1.1, h: 2.6, n: 'SHPEOKBGIM', dx: 1.0 }];
        crowd(G, rows, { enter: t0 - 1, leave: Math.max(t0 + 0.8, tTear - 0.58) });
      }

      tear(G, 'hero_', HERO_W, HERO_H, 0, cyHero, 0.03, { at: tTear, hand: 'hand.png', handH: P ? 2.0 : 2.35 });
      hits.push([tTear, 0.032]);

      if (kwTop.length) {
        const tTopOut = kwMain.length ? Math.min(diveStart - 0.15, tTear + 0.65) : Math.max(tTear + 0.8, diveStart - 0.15);
        wordVi(G, kwTop, P ? 0.58 : 0.62, P ? 0 : -2.35, P ? 2.25 : 1.15, 0.42, P ? VW * 0.84 : 2.5, t0 + 0.35, {
          out: tTopOut, kout: 'fly'
        });
      }
      if (kwMain.length) {
        const tKw = Math.min(diveStart - 0.55, tTear + 0.92);
        // Đặt chữ nhấn ở vùng trên (dọc) hoặc bên phải giữa (ngang) để không bao giờ đụng dải phụ đề đáy
        wordVi(G, kwMain, P ? 0.62 : 0.62, P ? 0 : 2.05, P ? 2.22 : 0.32, 0.52, P ? VW * 0.86 : 2.55, tKw, {
          out: isLast ? t1 + 5 : diveStart + 0.12, kout: 'fly'
        });
        hits.push([tKw, 0.028]);
      }

      // Hạ tấm nền đỏ ngay trước khi camera lao xuyên qua lỗ
      if (!isLast) {
        poseFns.push(s => {
          if (rbMesh) rbMesh.position.y = -10 * inn(seg(s, diveStart - 0.1, diveStart + 0.3));
        });
      }

      // Đường camera
      if (idx === 0) K.push([0, P ? 0.25 : 0.6, P ? -0.2 : -0.35, Z + CAM_D + 1.6, 0, cyHero - 0.08, CAM_D + 1.6]);
      K.push([Math.max(t0 + 0.4, tTear - 0.35), 0, cyHero - 0.04, Z + CAM_D - 0.5, 0, cyHero, CAM_D - 0.5]);
      K.push([tTear + 0.15, P ? -0.1 : -0.2, cyHero + 0.05, Z + CAM_D - 1.1, 0, cyHero, CAM_D - 1.1]);
      K.push([diveStart, P ? 0.12 : 0.35, cyHero + 0.04, Z + CAM_D - 1.4, 0, cyHero, CAM_D - 1.4]);
      if (!isLast) {
        K.push([t1 + 0.15, 0, cyHero, Z - 2.6, 0, 0, STEP_Z - 2.6, io]);
      } else {
        K.push([t1, 0.1, cyHero, Z + CAM_D - 1.8, 0, cyHero, CAM_D - 1.8]);
      }
    } else if (kieu === 'manh_ghep') {
      // ===== CẢNH MẢNH GHÉP VORONOI BAY VÀO RÁP =====
      const holeW = P ? 2.6 : 4.2, holeH = P ? 3.8 : 3.2;
      if (isLast) whenReady(() => put(G, card3('#1b1817', 26, 18), 0, 0, -1.6));
      else wallWithHole(G, '#1b1817', 0, 0, -1.6, 26, 18, 0, 0, holeW, holeH);

      card(G, 'red.png', P ? 4.8 : 5.8, P ? -0.4 : -0.6, 0.2, -0.55, 0.04, { in: t0 + 0.02, d: 0.22, out: isLast ? t1 + 5 : diveStart, kout: 'L', b: 0.02 });
      card(G, 'red.png', P ? 4.8 : 5.8, P ? 0.45 : 0.7, -0.1, -0.65, Math.PI - 0.05, { in: t0 + 0.08, d: 0.22, out: isLast ? t1 + 5 : diveStart, kout: 'R', b: 0.02 });
      scrap(G, 'cream.png', P ? 2.4 : 4.2, P ? -1.4 : -3.4, P ? 2.2 : 1.5, -0.9, -0.06);
      scrap(G, 'black.png', P ? 2.2 : 3.8, P ? 1.5 : 3.3, P ? -2.0 : -1.4, -0.85, 0.08);

      const nShards = sc.shards_n || 0;
      const shPre = sc.shards_pre;
      if (shPre && nShards > 0) {
        for (let i = 0; i < nShards; i++) tx(`${shPre}${i}.png`);
        shardsSet(G, shPre, P ? 2.85 : 2.35, P ? VW * 0.82 : 3.8, 0, P ? 0.05 : -0.18, 0.55, t0 + 0.28, isLast ? t1 + 5 : diveStart - 0.05);
        hits.push([t0 + 0.28 + nShards * 0.065 + 0.14, 0.04]);
      } else if (sc.panel_file) {
        card(G, sc.panel_file, P ? 2.85 : 2.35, 0, P ? 0.05 : -0.18, 0.4, -0.02, {
          maxW: VW * 0.82, in: t0 + 0.2, kin: 'slap', out: isLast ? t1 + 5 : diveStart, kout: 'fly'
        });
      }

      if (kwMain.length) {
        const tKw = t0 + Math.min(1.05, dur * 0.34);
        wordVi(G, kwMain, P ? 0.60 : 0.54, 0, P ? 2.25 : 1.28, P ? 1.05 : 0.55, P ? VW * 0.84 : 5.2, tKw, {
          out: isLast ? t1 + 5 : diveStart, kout: 'fly'
        });
        hits.push([tKw, 0.025]);
      }

      K.push([t0 + 0.32, P ? -0.35 : -0.7, 0.1, Z + CAM_D - 0.4, 0, P ? 0.2 : 0, CAM_D - 0.4, out]);
      K.push([diveStart, P ? 0.35 : 0.7, 0.05, Z + CAM_D - 1.2, 0, P ? 0.15 : 0, CAM_D - 1.2]);
      if (!isLast) K.push([t1 + 0.15, 0, 0, Z - 2.6, 0, 0, STEP_Z - 2.6, io]);
      else K.push([t1, 0.15, 0.05, Z + CAM_D - 1.6, 0, P ? 0.15 : 0, CAM_D - 1.6]);
    } else if (kieu === 'ho_so') {
      // ===== CẢNH HỒ SƠ BÍ ẨN / ĐÈN PIN CHIẾU SÁNG =====
      const holeW = P ? 2.6 : 4.2, holeH = P ? 3.8 : 3.2;
      if (isLast) whenReady(() => put(G, card3('#151211', 26, 18), 0, 0, -1.6));
      else wallWithHole(G, '#151211', 0, 0, -1.6, 26, 18, 0, 0, holeW, holeH);

      scrap(G, 'black.png', P ? 3.0 : 5.2, P ? -1.3 : -3.1, P ? 1.8 : 1.3, -1.2, -0.06);
      scrap(G, 'red.png', P ? 2.2 : 3.8, P ? 1.5 : 3.2, P ? 1.4 : -1.2, -1.1, 0.1);
      scrap(G, 'cream.png', P ? 2.5 : 4.4, P ? -1.4 : -2.6, P ? -1.7 : -1.4, -1.0, 0.05);

      const spot = new T.SpotLight('#ffd280', 0, 18, 0.34, 0.55, 1.1);
      G.add(spot, spot.target);
      spot.position.set(0, 0.6, 6.2);

      if (sc.panel_file) {
        card(G, sc.panel_file, P ? 2.9 : 2.38, 0, P ? 0.05 : -0.16, 0.25, -0.025, {
          maxW: VW * 0.82, in: t0 + 0.18, kin: 'up', d: 0.35, out: isLast ? t1 + 5 : diveStart, kout: 'D'
        });
      }
      if (sc.scrap_file) {
        card(G, sc.scrap_file, P ? 1.35 : 1.65, P ? 0.98 : 2.35, P ? -0.95 : -0.45, 0.65, 0.08, {
          maxW: VW * 0.44, in: t0 + dur * 0.42, kin: 'right', out: isLast ? t1 + 5 : diveStart, kout: 'R'
        });
      }

      if (kwMain.length || kwTop.length) {
        const kw = kwMain.length ? kwMain : kwTop;
        const tKw = t0 + Math.min(0.85, dur * 0.3);
        wordVi(G, kw, P ? 0.58 : 0.52, 0, P ? 2.25 : 1.24, P ? 0.95 : 0.48, P ? VW * 0.84 : 5.0, tKw, {
          out: isLast ? t1 + 5 : diveStart, kout: 'fly'
        });
        hits.push([tKw, 0.026]);
      }

      // Hạ sáng tổng thể + quét đèn pin ấm qua bức hồ sơ (không phủ flash trắng gây xám)
      lightFns.push(t => {
        const active = io(seg(t, t0, t0 + 0.45)) * (1 - io(seg(t, diveStart - 0.1, diveStart + 0.35)));
        if (active <= 0.001) { spot.intensity = 0; return; }
        light.sun = mix(light.sun, 0.62, active);
        light.fill = mix(light.fill, 0.34, active);
        spot.intensity = 46 * active;
        const p = seg(t, t0, diveStart);
        spot.target.position.set(Math.sin(p * Math.PI * 2.2) * (P ? 1.0 : 2.1), Math.cos(p * Math.PI * 1.6) * 0.55, 0.2);
      });

      K.push([t0 + 0.35, 0, P ? 0.25 : 0.05, Z + CAM_D - 0.2, 0, P ? 0.25 : 0.05, CAM_D - 0.2, out]);
      K.push([diveStart, P ? -0.12 : -0.25, P ? 0.2 : 0.05, Z + CAM_D - 1.7, 0, P ? 0.25 : 0.05, CAM_D - 1.7]);
      if (!isLast) K.push([t1 + 0.15, 0, 0, Z - 2.6, 0, 0, STEP_Z - 2.6, io]);
      else K.push([t1, 0, P ? 0.2 : 0.05, Z + CAM_D - 2.0, 0, P ? 0.25 : 0.05, CAM_D - 2.0]);
    } else if (kieu === 'khoanh_do') {
      // ===== CẢNH KHOANH MỰC ĐỎ (BẮT GIỮ / SỰ THẬT / CHỐT HẠ) =====
      const holeW = P ? 2.6 : 4.2, holeH = P ? 3.8 : 3.2;
      if (isLast) whenReady(() => put(G, card3('#1b1817', 26, 18), 0, 0, -1.6));
      else wallWithHole(G, '#1b1817', 0, 0, -1.6, 26, 18, 0, 0, holeW, holeH);

      card(G, 'red.png', P ? 5.0 : 6.0, 0, 0.1, -0.5, 0.03, { in: t0 + 0.02, d: 0.2, out: isLast ? t1 + 5 : diveStart, kout: 'U', b: 0.02 });
      card(G, 'red.png', P ? 5.0 : 6.0, 0.3, -0.1, -0.6, Math.PI, { in: t0 + 0.08, d: 0.2, out: isLast ? t1 + 5 : diveStart, kout: 'U', b: 0.02 });
      scrap(G, 'cream.png', P ? 2.3 : 3.8, P ? -1.4 : -3.1, P ? -1.6 : -1.1, -0.25, 0.07);
      scrap(G, 'black.png', P ? 2.2 : 3.6, P ? 1.4 : 3.0, P ? 2.0 : 1.3, -0.25, -0.09);

      const subjY = P ? 0.05 : -0.18;
      if (sc.panel_file) {
        card(G, sc.panel_file, P ? 2.75 : 2.35, 0, subjY, 0.35, -0.03, {
          maxW: VW * 0.78, in: t0 + 0.22, kin: 'slap', out: isLast ? t1 + 5 : diveStart, kout: 'U'
        });
      }
      const tRing = t0 + Math.min(0.95, dur * 0.32);
      redRing(G, 0, subjY, 0.68, P ? 1.2 : 1.32, P ? 1.42 : 1.22, tRing, tRing + 0.42, isLast ? t1 + 5 : diveStart);
      hits.push([tRing, 0.045]);

      if (kwMain.length) {
        const tKw = tRing + 0.35;
        wordVi(G, kwMain, P ? 0.62 : 0.54, 0, P ? 2.25 : 1.28, P ? 0.95 : 0.55, P ? VW * 0.86 : 5.2, tKw, {
          out: isLast ? t1 + 5 : diveStart, kout: 'U'
        });
        hits.push([tKw, 0.032]);
      }

      K.push([t0 + 0.28, 0, P ? 0.05 : 0.02, Z + CAM_D - 0.4, 0, P ? 0.05 : 0.02, CAM_D - 0.4, out]);
      K.push([diveStart, P ? 0.1 : 0.2, P ? 0.05 : 0.02, Z + CAM_D - 1.1, 0, P ? 0.05 : 0.02, CAM_D - 1.1]);
      if (!isLast) K.push([t1 + 0.15, 0, 0, Z - 2.6, 0, 0, STEP_Z - 2.6, io]);
      else K.push([t1, 0, P ? 0.05 : 0.02, Z + CAM_D - 1.4, 0, P ? 0.05 : 0.02, CAM_D - 1.4]);
    } else if (kieu === 've_tuong') {
      // ===== CẢNH VỀ TƯỜNG: ẢNH CHÍNH BAY NGƯỢC VÀO LỖ ĐỎ + ĐÈN CHỚP =====
      whenReady(() => put(G, paper(tx('redbg.jpg'), 10, 10), 0, 0, -0.58));
      wallWithHole(G, '#1b1817', 0, 0, -0.05, 24, 16, 0, cyHero, HERO_W * 0.95, HERO_H * 0.96);
      scrap(G, 'red.png', P ? 2.4 : 3.4, P ? -1.6 : -3.3, P ? 2.2 : 1.5, 0.07, -0.08);
      scrap(G, 'cream.png', P ? 2.2 : 2.8, P ? 1.6 : 3.4, P ? -1.9 : -1.2, 0.09, 0.07);
      addTape(G, HERO_W, HERO_H, 0, cyHero, 0.045);

      const tLand = t0 + Math.min(1.0, dur * 0.35);
      const tr = tear(G, 'hero_', HERO_W, HERO_H, 0, cyHero, 0.03, { at: t0 + 999, startTorn: true });
      poseFns.push(s => tr.back(s, tLand - 0.42, tLand));
      hits.push([tLand, 0.04]);

      if (sc.dam_dong !== false) {
        const rows = P
          ? [{ z: 1.6, y: -1.7, h: 2.0, n: 'RMBLCFJ', dx: 0.56 }, { z: 2.5, y: -2.22, h: 2.15, n: 'SHPOKG', dx: 0.62 }]
          : [{ z: 1.7, y: -0.62, h: 2.5, n: 'RMBIDLCQFNJAO', dx: 0.88 }, { z: 2.8, y: -1.1, h: 2.6, n: 'SHPEOKBGIM', dx: 1.0 }];
        crowd(G, rows, { enter: tLand + 0.15, leave: 999 });
      }
      lightFns.push(t => {
        for (const ft of [tLand + 0.5, tLand + 1.4, tLand + 2.3]) {
          if (t >= ft && t < ft + 0.45) light.flash = Math.max(light.flash, 0.38 * Math.exp(-(t - ft) * 11));
        }
      });

      if (kwMain.length) {
        wordVi(G, kwMain, P ? 0.62 : 0.58, P ? 0 : -2.35, P ? 2.25 : 1.15, 0.55, P ? VW * 0.86 : 2.8, tLand + 0.25, { out: 999 });
      }

      K.push([t0 + 0.35, 0, cyHero, Z + CAM_D - 0.6, 0, cyHero, CAM_D - 0.6, out]);
      K.push([t1, P ? -0.1 : -0.2, cyHero - 0.08, Z + CAM_D + 0.7, 0, cyHero, CAM_D + 0.7]);
    } else {
      // ===== CẢNH GẬP NỔI (MẶC ĐỊNH — POP-UP BÁO GIẤY 3D) =====
      const holeW = P ? 2.6 : 4.2, holeH = P ? 3.8 : 3.2;
      if (isLast) whenReady(() => put(G, card3('#1b1817', 26, 18), 0, 0, -1.6));
      else wallWithHole(G, '#1b1817', 0, 0, -1.6, 26, 18, 0, 0, holeW, holeH);

      scrap(G, 'red.png', P ? 2.8 : 5.2, P ? 1.4 : 2.8, P ? -1.7 : -1.3, -1.15, 0.08);
      scrap(G, 'cream.png', P ? 2.6 : 4.8, P ? -1.4 : -2.9, P ? 1.8 : 1.2, -1.05, -0.06);
      scrap(G, 'black.png', P ? 2.2 : 3.6, P ? 1.5 : 3.4, P ? 1.9 : 1.5, -1.2, 0.11);

      const cardH = P ? 2.85 : 2.4;
      const cardBottomY = P ? -1.32 : -1.36;
      if (sc.panel_file) {
        card(G, sc.panel_file, cardH, 0, cardBottomY, 0.2, idx % 2 ? -0.03 : 0.03, {
          maxW: VW * 0.82, in: t0 + 0.16, kin: 'fold', pivot: 'bottom', d: 0.34,
          out: isLast ? t1 + 5 : diveStart, kout: idx % 2 ? 'L' : 'R'
        });
        hits.push([t0 + 0.46, 0.022]);
      }
      if (sc.scrap_file) {
        const t2 = t0 + dur * 0.48;
        card(G, sc.scrap_file, P ? 1.38 : 1.7, P ? 0.95 : 2.4, P ? -0.9 : -0.42, 0.65, -0.07, {
          maxW: VW * 0.45, in: t2, kin: 'slap', out: isLast ? t1 + 5 : diveStart, kout: 'R'
        });
        hits.push([t2 + 0.15, 0.024]);
      }

      if (kwMain.length || kwTop.length) {
        const kw = kwMain.length ? kwMain : kwTop;
        const tKw = t0 + Math.min(0.68, dur * 0.24);
        wordVi(G, kw, P ? 0.60 : 0.54, 0, P ? 2.25 : 1.28, P ? 0.95 : 0.55, P ? VW * 0.86 : 5.2, tKw, {
          out: isLast ? t1 + 5 : diveStart, kout: 'fly'
        });
        hits.push([tKw, 0.026]);
      }

      const dir = idx % 2 ? 1 : -1;
      K.push([t0 + 0.32, dir * (P ? -0.25 : -0.55), P ? 0.15 : 0.05, Z + CAM_D - 0.3, 0, P ? 0.18 : 0.02, CAM_D - 0.3, out]);
      K.push([diveStart, dir * (P ? 0.28 : 0.6), P ? 0.1 : 0.0, Z + CAM_D - 1.2, 0, P ? 0.15 : 0.02, CAM_D - 1.2]);
      if (!isLast) K.push([t1 + 0.15, 0, 0, Z - 2.6, 0, 0, STEP_Z - 2.6, io]);
      else K.push([t1, dir * 0.15, P ? 0.1 : 0.0, Z + CAM_D - 1.5, 0, P ? 0.15 : 0.02, CAM_D - 1.5]);
    }
  });

  // Đảm bảo danh sách keyframe camera luôn sắp xếp tăng dần theo thời gian
  K.sort((a, b) => a[0] - b[0]);
  const Kclean = [];
  for (const k of K) {
    if (!Kclean.length || k[0] > Kclean[Kclean.length - 1][0] + 0.02) Kclean.push(k);
  }
  if (!Kclean.length) Kclean.push([0, 0, 0, CAM_D, 0, 0, CAM_D]);

  film({
    camera: Kclean,
    hits,
    pose: (s, w, t) => { for (const f of poseFns) f(s, w, t); },
    light: t => { for (const f of lightFns) f(t); },
    subs: D.phu_de ? (D.subs || []) : [],
    kenh: D.kenh || '',
  });
}

main().catch(e => { console.log('DIRECTOR ' + (e && e.stack || e)); window.initError = String(e); });
