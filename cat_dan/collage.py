# -*- coding: utf-8 -*-
"""Bộ xử lý hình cắt dán báo giấy 3D (halftone, viền xé, chữ cắt báo tiếng Việt, tách chủ thể).
Chuyển thể từ skill paper-collage-film + bo-sung-golden-sea/chu_viet.py cho Xưởng Kể Chuyện."""
import glob
import json
import os
import unicodedata
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
REPO = HERE.parent

CREAM = np.array((240, 234, 220), np.float32)
RED = (196, 26, 24)
INK = (26, 23, 22)
PAPER = (238, 230, 212)


def noise(h, w, cells, seed):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    a = 1.0
    tot = 0.0
    for c in cells:
        g = r.standard_normal((max(3, h // c + 3), max(3, w // c + 3))).astype(np.float32)
        out += a * cv2.resize(g, (w, h), interpolation=cv2.INTER_CUBIC)
        tot += a
        a *= 0.55
    return out / tot


def halftone(g, p=8, ang=45, ink=(24, 21, 20), paper=(236, 228, 210), mix=0.45):
    """Ảnh xám + chấm lưới in báo xoay góc. mix càng cao càng giữ rõ khuôn mặt."""
    h, w = g.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    t = np.deg2rad(ang)
    u = (x * np.cos(t) + y * np.sin(t)) * np.pi / p
    v = (-x * np.sin(t) + y * np.cos(t)) * np.pi / p
    s = (np.cos(u) * np.cos(v) + 1) / 2
    G = cv2.GaussianBlur(g.astype(np.float32) / 255.0, (0, 0), p * 0.3)
    t = np.clip(np.clip((G - s * 0.82 - 0.06) * 5 + 0.5, 0, 1) * (1 - mix) + (g / 255.0) * mix, 0, 1)
    t = np.clip(t + noise(h, w, (3,), 3) * 0.035, 0, 1)[..., None]
    return (np.array(ink) * (1 - t) + np.array(paper) * t).astype(np.uint8)


def lev(g, lo=1, hi=99, gam=0.85):
    a, b = np.percentile(g, (lo, hi))
    return (np.clip((g.astype(np.float32) - a) / max(1, b - a), 0, 1) ** gam * 255).astype(np.uint8)


def aa(x):
    return np.clip(x / 1.6 + 0.5, 0, 1)[..., None]


def sv(a, al, out_dir, name):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(np.dstack([np.clip(a, 0, 255).astype(np.uint8), np.clip(al, 0, 255).astype(np.uint8)]))
    im.save(out_dir / f"{name}.png", optimize=True)


def grey(src, box=None):
    g = src if isinstance(src, np.ndarray) else np.array(Image.open(src).convert("L"))
    h, w = g.shape[:2]
    if box:
        g = g[int(box[1] * h):int(box[3] * h), int(box[0] * w):int(box[2] * w)]
    return g


def fit(g, size):
    s = size / max(g.shape[:2])
    return cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)


def flat(col, h, w, seed, amp=9):
    return np.dstack([np.full((h, w), v, np.float32) for v in col]) + noise(h, w, (300, 5, 2), seed)[..., None] * amp


def torn(src, out_dir, name, size=960, dot=6, seed=1, box=None, colour=False, gam=0.85):
    im = src if colour else lev(fit(grey(src, box), size), gam=gam)
    h, w = im.shape[:2]
    rgb = im.astype(np.float32) if colour else halftone(im, dot).astype(np.float32)
    y, x = np.mgrid[0:h, 0:w]
    d = np.minimum(np.minimum(x, w - x), np.minimum(y, h - y)).astype(np.float32) - 22 + noise(h, w, (120, 40, 14), seed) * 20
    c = np.clip(12 + noise(h, w, (80, 30), seed + 50) * 18, 2, 40)
    f = np.clip(238 + noise(h, w, (4, 2), seed + 9) * 14, 190, 255)[..., None] * np.array((1, 0.985, 0.95))
    sv(rgb * aa(d - c) + f * (1 - aa(d - c)), aa(d)[..., 0] * 255, out_dir, name)


def panel(src, out_dir, name, height=1100, box=None, oval=False, dot=6, gam=0.92):
    """Thẻ ảnh báo giấy cắt thẳng mép kem, dựng pop-up 3D."""
    g = grey(src, box)
    # Cắt gọn nếu ảnh quá dài hoặc quá hẹp để không méo khung hình
    h0, w0 = g.shape
    ratio = w0 / max(1, h0)
    if ratio > 1.75:
        nw = int(h0 * 1.75)
        x0 = (w0 - nw) // 2
        g = g[:, x0:x0 + nw]
    elif ratio < 0.58:
        nh = int(w0 / 0.58)
        y0 = (h0 - nh) // 2
        g = g[y0:y0 + nh, :]
    k = height / max(1, g.shape[0])
    g = cv2.resize(g, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC if k > 1 else cv2.INTER_AREA)
    if k > 1.5:
        g = cv2.GaussianBlur(g, (0, 0), k * 0.8)
    rgb = halftone(lev(g, gam=gam), dot, mix=0.58)
    h, w = g.shape
    p = 28
    m = np.zeros((h + 2 * p, w + 2 * p), np.uint8)
    o = np.tile(CREAM, (h + 2 * p, w + 2 * p, 1))
    if oval:
        i = np.zeros((h, w), np.uint8)
        cv2.ellipse(i, (w // 2, h // 2), (w // 2 - 6, h // 2 - 6), 0, 0, 360, 255, -1, cv2.LINE_AA)
        i = i[..., None] / 255.0
        o[p:-p, p:-p] = rgb * i + CREAM * (1 - i)
        cv2.ellipse(m, (w // 2 + p, h // 2 + p), (w // 2 + p - 6, h // 2 + p - 6), 0, 0, 360, 255, -1, cv2.LINE_AA)
    else:
        o[p:-p, p:-p] = rgb
        r = np.random.default_rng(abs(hash(name)) % 100000 + h).integers(3, 20, 8)
        H, W = m.shape
        cv2.fillPoly(m, [np.array([(r[0], r[1]), (W - r[2], r[3]), (W - r[4], H - r[5]), (r[6], H - r[7])])], 255, cv2.LINE_AA)
    sv(o, m, out_dir, name)
    return (m.shape[1], m.shape[0])


def cutout(src, out_dir, name, height=1100, dot=6, border=10, gam=0.95, snip=3.0, holes=True):
    im = src if isinstance(src, Image.Image) else Image.open(src)
    a = np.array(im.convert("RGBA"))
    ys, xs = np.where(a[..., 3] > 100)
    if not len(ys) or a[..., 3].min() >= 100:
        return panel(src, out_dir, name, height=height, dot=dot, gam=gam)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    k = height / a.shape[0]
    a = cv2.resize(a, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    pad = 30
    g = cv2.copyMakeBorder(cv2.cvtColor(a[..., :3], cv2.COLOR_RGB2GRAY), pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    A = cv2.copyMakeBorder(a[..., 3], pad, pad, pad, pad, cv2.BORDER_CONSTANT)
    m = (A > 110).astype(np.uint8) * 255
    lo, hi = np.percentile(g[m > 0], (1, 98.5))
    gg = (np.clip((g.astype(np.float32) - lo) / max(1, hi - lo), 0, 1) ** gam * 240).astype(np.uint8)
    o = cv2.dilate(m, cv2.getStructuringElement(2, (2 * border - 1,) * 2))
    cs, hr = cv2.findContours(o, cv2.RETR_CCOMP, 1)
    al = np.zeros_like(m)
    for j, c in enumerate(cs):
        if hr[0][j][3] < 0 and cv2.contourArea(c) > 600:
            cv2.fillPoly(al, [cv2.approxPolyDP(c, snip, True)], 255, cv2.LINE_AA)
    for j, c in enumerate(cs):
        if hr[0][j][3] >= 0 and holes and cv2.contourArea(c) > 1200:
            cv2.fillPoly(al, [cv2.approxPolyDP(c, snip, True)], 0, cv2.LINE_AA)
    pm = cv2.GaussianBlur(A, (0, 0), 0.9)[..., None] / 255.0
    sv(halftone(gg, dot, mix=0.52) * pm + CREAM * (1 - pm), al, out_dir, name)
    return (al.shape[1], al.shape[0])


def base(out_dir):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    torn(flat((200, 30, 26), 440, 880, 30), out_dir, "red", seed=31, colour=True)
    torn(flat((30, 27, 26), 560, 840, 33, 8), out_dir, "black", seed=34, colour=True)
    torn(flat((232, 224, 206), 500, 860, 36, 8), out_dir, "cream", seed=37, colour=True)
    Image.fromarray(flat(RED, 1024, 1024, 35, 13).clip(0, 255).astype(np.uint8)).save(out_dir / "redbg.jpg", quality=92)
    b = noise(768, 768, (50, 10, 4, 2), 40)
    Image.fromarray(((b - b.min()) / max(1e-6, np.ptp(b)) * 255).astype(np.uint8)).save(out_dir / "bump.png")


def _font_candidates():
    """Danh sách font ĐẬM (static bold) hỗ trợ đủ dấu tiếng Việt trên Linux, Windows và macOS."""
    repo_fonts = [
        str(REPO / "ke_chuyen" / "chu" / "than-800.otf"),
        str(REPO / "ke_chuyen" / "chu" / "than-700.otf"),
    ]
    sys_fonts = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
        "C:/Windows/Fonts/timesbd.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/georgiab.ttf",
        "C:/Windows/Fonts/tahomabd.ttf",
        "C:/Windows/Fonts/ariblk.ttf",
        "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        str(REPO / "engine" / "assets" / "fonts" / "Montserrat.ttf"),
    ]
    found = [p for p in repo_fonts + sys_fonts if os.path.exists(p)]
    if not found:
        raise RuntimeError("Không tìm thấy phông chữ nào để vẽ chữ cắt báo.")
    return found


def _has_glyph(font, ch):
    try:
        m1 = font.getmask(ch)
        m2 = font.getmask("\U0010FFFF")
        return (m1.size, bytes(m1)) != (m2.size, bytes(m2)) and m1.size[0] > 0 and m1.size[1] > 0
    except Exception:
        return False


def word_vi(text, out_dir, pre, size=340, seed=0):
    """Tạo từng chữ cắt dán kiểu thư báo hỗ trợ đầy đủ tiếng Việt có dấu.
    Trả về danh sách metadata [{'file': ..., 'w': ..., 'h': ..., 'gap': bool}] để director dàn trang có khoảng cách giữa các từ."""
    text = unicodedata.normalize("NFC", str(text or "")).strip().upper()
    if not text:
        return []
    cands = _font_candidates()
    # Chọn tối đa 4 font khác kiểu để tạo vẻ cắt từ nhiều tờ báo khác nhau
    pool = cands[:4]
    while len(pool) < 4:
        pool.append(cands[len(pool) % len(cands)])
    looks = [
        (pool[0], PAPER, INK),
        (pool[1], INK, PAPER),
        (pool[2], RED, PAPER),
        (pool[3], PAPER, INK),
        (pool[2], INK, PAPER),
        (pool[1], PAPER, RED),
    ]
    pad = int(size * 0.14)
    meta = []
    idx = 0
    need_gap = False
    for ch in text:
        if ch.isspace():
            need_gap = True
            continue
        path, back, ink = looks[(idx + len(text) + seed) % len(looks)]
        font = None
        for fp in [path] + cands:
            try:
                f = ImageFont.truetype(fp, size)
                if _has_glyph(f, ch):
                    font = f
                    break
            except Exception:
                continue
        if font is None:
            font = ImageFont.truetype(cands[0], size)
        x0, y0, x1, y1 = font.getbbox(ch)
        cw = max(24, x1 - x0)
        ch_h = max(24, y1 - y0)
        im = Image.new("RGB", (cw + 2 * pad, ch_h + 2 * pad), back)
        ImageDraw.Draw(im).text((pad - x0, pad - y0), ch, font=font, fill=ink)
        a = np.array(im).astype(np.float32)
        h, w = a.shape[:2]
        s = 500 + idx + seed + sum(ord(c) for c in pre)
        a += noise(h, w, (28, 4, 2), s)[..., None] * 11
        rng = np.random.default_rng(s)
        cut = lambda: int(rng.integers(2, max(4, int(pad * 0.72))))
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [np.array([(cut(), cut()), (w - cut(), cut()), (w - cut(), h - cut()), (cut(), h - cut())])], 255, cv2.LINE_AA)
        fname = f"{pre}{idx}"
        sv(a, mask, out_dir, fname)
        meta.append({"file": f"{fname}.png", "w": int(w), "h": int(h), "gap": need_gap})
        need_gap = False
        idx += 1
    return meta


def mask_hero(src_path, dst_path):
    """Tạo mặt nạ trắng-đen cho ảnh chính để bàn tay xé chủ thể khỏi bức tường giấy.
    Ưu tiên: (1) kênh trong suốt sẵn của PNG -> (2) AI rembg -> (3) GrabCut -> (4) khung trung tâm hữu cơ."""
    im = Image.open(src_path)
    if im.mode == "RGBA":
        alpha = np.array(im.split()[-1])
        bg_frac = float((alpha < 100).mean())
        fg_frac = float((alpha > 150).mean())
        if 0.08 <= bg_frac <= 0.90 and 0.08 <= fg_frac <= 0.92:
            Image.fromarray(np.where(alpha > 120, 255, 0).astype(np.uint8)).save(dst_path)
            return "alpha"

    rgb = im.convert("RGB")
    # 2. Thử tách nền AI rembg (nếu có cài và chạy ổn)
    try:
        from rembg import new_session, remove
        for model_name in ("birefnet-general-lite", "u2netp"):
            try:
                sess = new_session(model_name)
                m = remove(rgb, session=sess, only_mask=True)
                arr = np.array(m.convert("L"))
                frac = float((arr > 127).mean())
                if 0.09 <= frac <= 0.86:
                    Image.fromarray(arr).save(dst_path)
                    return f"rembg:{model_name}"
            except Exception:
                continue
    except Exception:
        pass

    # 3. Dự phòng thông minh bằng OpenCV GrabCut (không cần tải model)
    try:
        a = np.array(rgb)
        h, w = a.shape[:2]
        scale = min(1.0, 640.0 / max(h, w))
        sm = cv2.resize(a, (max(64, int(w * scale)), max(64, int(h * scale))), interpolation=cv2.INTER_AREA)
        sh, sw = sm.shape[:2]
        mg = np.zeros((sh, sw), np.uint8)
        rect = (int(sw * 0.12), int(sh * 0.08), int(sw * 0.76), int(sh * 0.86))
        bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
        cv2.grabCut(sm, mg, rect, bgd, fgd, 4, cv2.GC_INIT_WITH_RECT)
        bin_m = np.where((mg == 2) | (mg == 0), 0, 255).astype(np.uint8)
        frac = float((bin_m > 127).mean())
        if 0.14 <= frac <= 0.82:
            full_m = cv2.resize(bin_m, (w, h), interpolation=cv2.INTER_CUBIC)
            Image.fromarray(np.where(full_m > 127, 255, 0).astype(np.uint8)).save(dst_path)
            return "grabcut"
    except Exception:
        pass

    # 4. Dự phòng an toàn tuyệt đối: hình oval chân dung trung tâm (luôn xé đẹp)
    w, h = rgb.size
    m = np.zeros((h, w), np.uint8)
    cv2.ellipse(m, (w // 2, int(h * 0.52)), (int(w * 0.34), int(h * 0.42)), 0, 0, 360, 255, -1, cv2.LINE_AA)
    Image.fromarray(m).save(dst_path)
    return "oval"


def tear_set(src, mask, out_dir, pre="", height=1440, margin=22, smooth=61, boost=1.18, floor=True):
    """Tạo bộ 4 lớp cho ảnh chính bị bàn tay xé: full, piece, hole, back.
    Chỉ chủ thể chính giữ màu thật; xung quanh là giấy báo chấm bi đen trắng."""
    im = Image.open(src).convert("RGB")
    mk = Image.open(mask)
    mk = (mk.split()[-1] if mk.mode == "RGBA" else mk.convert("L")).resize(im.size)

    # Giữ tỉ lệ khung ảnh chính hợp lý (0.62 .. 1.15) để khi camera lao xuyên qua lỗ không bị hẹp hay bẹt
    w0, h0 = im.size
    ar = w0 / max(1, h0)
    if ar > 1.18:
        nw = int(h0 * 1.15)
        x0 = (w0 - nw) // 2
        im = im.crop((x0, 0, x0 + nw, h0))
        mk = mk.crop((x0, 0, x0 + nw, h0))
    elif ar < 0.60:
        nh = int(w0 / 0.62)
        y0 = (h0 - nh) // 2
        im = im.crop((0, y0, w0, y0 + nh))
        mk = mk.crop((0, y0, w0, y0 + nh))

    k = height / im.height
    S = (max(320, int(im.width * k)), height)
    hero = np.array(im.resize(S, Image.LANCZOS))
    mk = np.array(mk.resize(S, Image.LANCZOS))

    b = (mk > 127).astype(np.uint8)
    num, l, st, _ = cv2.connectedComponentsWithStats(b)
    if num > 1:
        b = (l == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    else:
        h, w = b.shape
        cv2.ellipse(b, (w // 2, int(h * 0.52)), (int(w * 0.33), int(h * 0.4)), 0, 0, 360, 1, -1)
    ksize = max(15, (smooth // 2) * 2 + 1)
    b_open = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(2, (ksize, ksize)))
    if b_open.mean() > 0.06:
        b = b_open
    h, w = b.shape

    g = lev(cv2.cvtColor(hero, cv2.COLOR_RGB2GRAY), gam=0.75)
    bw = halftone(g, 7).astype(np.float32)
    c = np.clip((hero / 255.0) ** 0.8 * 1.14, 0, 1)
    L = c.mean(2, keepdims=True)
    c = np.clip(L + (c - L) * boost, 0, 1) * 255.0
    e = cv2.GaussianBlur((mk / 255.0 * cv2.dilate(b, np.ones((7, 7)))).astype(np.float32), (0, 0), 1.5)[..., None]
    full = bw * (1 - e) + c * e
    y, x = np.mgrid[0:h, 0:w]
    d = cv2.distanceTransform(1 - b, 2, 5) - cv2.distanceTransform(b, 2, 5) - margin
    if floor:
        d = np.maximum(d, y - (h - int(h * 0.05)))
    edge = max(36, int(min(h, w) * 0.032))
    d = np.maximum(np.maximum(np.maximum(d, x - (w - edge)), edge - x), edge - y)
    d = d + noise(h, w, (120, 48, 18), 11) * 24 + noise(h, w, (8, 4), 12) * 4
    w1 = np.clip(14 + noise(h, w, (90, 34), 13) * 22, 3, 48) + noise(h, w, (7, 3), 14) * 3
    w2 = np.clip(16 + noise(h, w, (100, 38), 15) * 22, 3, 48) + noise(h, w, (7, 3), 16) * 3
    fib = np.clip(236 + noise(h, w, (5, 2), 17) * 16, 190, 255)[..., None] * np.array((1, 0.985, 0.95))

    pa = aa(w1 - d)[..., 0] * 255
    sv(full * aa(-d) + fib * (1 - aa(-d)), pa, out_dir, pre + "piece")
    sv(bw * aa(d) + fib * (1 - aa(d)), aa(d + w2)[..., 0] * 255, out_dir, pre + "hole")
    sv(full, np.full((h, w), 255), out_dir, pre + "full")
    back_rgb = np.clip(226 + noise(h, w, (4, 2), 18) * 8 - (255 - cv2.GaussianBlur(g, (0, 0), 6).astype(np.float32)) * 0.08, 0, 255)[..., None] * np.array((1, 0.965, 0.89))
    sv(back_rgb, pa, out_dir, pre + "back")
    return round(3.2 * w / h, 4)


def shards(src, out_dir, pre, n=10, height=1100, dot=6, seed=5):
    """Xé một bức ảnh thành n mảnh giấy báo Voronoi rời nhau để ghép bay vào 3D."""
    g = lev(fit(grey(src), height), gam=0.88)
    h, w = g.shape
    rgb = halftone(g, dot, mix=0.58).astype(np.float32)
    r = np.random.default_rng(seed)
    cols = 3
    rows = -(-n // cols)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    nn = noise(h, w, (50, 14, 5), 90 + seed) * 18
    meta = []
    pts = [((i + 0.5 + r.uniform(-0.28, 0.28)) * w / cols, (j + 0.5 + r.uniform(-0.28, 0.28)) * h / rows)
           for j in range(rows) for i in range(cols)][:n]
    D = np.stack([np.hypot(x - a + nn, y - b + nn * 0.6) for a, b in pts])
    for q in range(n):
        d = np.minimum((np.min(np.delete(D, q, 0), 0) - D[q]) / 2 + 8,
                       np.minimum(np.minimum(x, w - x), np.minimum(y, h - y)) - 8 + nn * 0.4)
        al = aa(d)[..., 0] * 255
        f = aa(d - np.clip(8 + noise(h, w, (60, 18), 100 + q + seed) * 10, 2, 20))
        im = rgb * f + CREAM * (1 - f)
        ys, xs = np.where(al > 8)
        if not len(ys):
            continue
        b = [int(v) for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)]
        sv(im[b[1]:b[3], b[0]:b[2]], al[b[1]:b[3], b[0]:b[2]], out_dir, f"{pre}{len(meta)}")
        meta.append(b)
    out_dir = Path(out_dir)
    json.dump({"w": int(w), "h": int(h), "boxes": meta}, open(out_dir / f"{pre}.json", "w", encoding="utf-8"))
    return len(meta)


def make_fallback_photo(dst_path, title="HỒ SƠ BÍ MẬT", seed=1, portrait=True):
    """Tạo ảnh tư liệu báo chí dự phòng khi không tải được ảnh từ Wikimedia để phim không bao giờ lỗi."""
    w, h = (900, 1200) if portrait else (1200, 900)
    bg = flat((222, 212, 192), h, w, seed * 17 + 3, amp=12).clip(0, 255).astype(np.uint8)
    im = Image.fromarray(bg)
    dr = ImageDraw.Draw(im)
    # Khung báo cổ điển
    dr.rectangle([42, 42, w - 42, h - 42], outline=(35, 30, 28), width=5)
    dr.rectangle([58, 58, w - 58, h - 58], outline=(60, 52, 48), width=2)
    dr.rectangle([74, 84, w - 74, 152], fill=(28, 25, 24))
    # Đường kẻ cột báo + khung ảnh giả cổ
    rng = np.random.default_rng(seed + 42)
    for y in range(180, h - 100, 28):
        if y < int(h * 0.56):
            continue
        x2 = int(w - 86 - rng.integers(0, 180))
        dr.rectangle([82, y, x2, y + 10], fill=(70, 65, 60))
    # Hình bóng trung tâm (chìa khóa / hồ sơ / khung ảnh cổ)
    cx, cy = w // 2, int(h * 0.36)
    dr.rectangle([cx - 210, cy - 170, cx + 210, cy + 170], fill=(54, 48, 44), outline=(22, 20, 19), width=4)
    dr.ellipse([cx - 95, cy - 95, cx + 95, cy + 95], fill=(176, 36, 32), outline=(240, 232, 215), width=6)
    dr.ellipse([cx - 42, cy - 42, cx + 42, cy + 42], fill=(238, 230, 212))
    # Tiêu đề trên băng đen
    cands = _font_candidates()
    try:
        f = ImageFont.truetype(cands[0], 40)
        label = unicodedata.normalize("NFC", str(title or "HỒ SƠ")).upper()[:26]
        bx = f.getbbox(label)
        tw = bx[2] - bx[0]
        dr.text(((w - tw) // 2, 96), label, font=f, fill=(242, 234, 218))
    except Exception:
        pass
    im.save(dst_path, quality=92)
    return dst_path
