# -*- coding: utf-8 -*-
"""Kịch bản chữ + ảnh tải lên / Wikimedia -> phim Cắt dán báo giấy 3D (Three.js) có giọng đọc tiếng Việt VieNeu.
Cách gọi (giống anime/lam_phim.py và mo_xe/lam.py, hỗ trợ chia tối đa 20 máy chạy song song trên GitHub Actions):
  python cat_dan/lam_phim.py --giong job.json tam [anh.json]   đọc lời, xử lý ảnh cắt giấy -> tam/du_lieu.json, tieng.m4a, tex/, viec.json
  python cat_dan/lam_phim.py --phan tam k                      dựng khúc hình thứ k -> tam/hinh_kkk.mp4
  python cat_dan/lam_phim.py --ghep tam out                    ghép hình + tiếng + ảnh bìa -> out/<tên>.mp4, bia.jpg, info.json
  python cat_dan/lam_phim.py job.json out [anh.json]           dựng trọn bộ trên 1 máy (cục bộ)
Biến môi trường:
  FAKE_TTS=1     dùng tiếng bíp thay VieNeu để thử nhanh
  N_SAMPLES=4    số lớp tích lũy xóa phông mỗi khung hình (mặc định: nhanh=4, dep=8)
"""
import base64
import functools
import glob
import http.server
import json
import os
import re
import socketserver
import subprocess
import sys
import threading
import time
import traceback
import unicodedata
from pathlib import Path

O = Path(__file__).resolve().parent
REPO = O.parent
sys.path.insert(0, str(O))
sys.path.insert(0, str(REPO / "ke_chuyen"))

FF = os.environ.get("FFMPEG", "ffmpeg")
FPS = int(os.environ.get("FPS", "24"))
KHUC = float(os.environ.get("GIAY_KHUC", "5"))


def log(*a):
    print(*a, flush=True)


# ---------------- đọc kịch bản (khớp 1:1 với cat_dan/parser.js) ----------------
KIEU_MAP = {
    "tuong xe": "tuong_xe", "xe tuong": "tuong_xe", "mo man": "tuong_xe", "tuong_xe": "tuong_xe",
    "gap noi": "gap_noi", "lat trang": "gap_noi", "bao lat": "gap_noi", "gap_noi": "gap_noi",
    "manh ghep": "manh_ghep", "xep manh": "manh_ghep", "vo manh": "manh_ghep", "manh_ghep": "manh_ghep",
    "ho so": "ho_so", "den pin": "ho_so", "bi an": "ho_so", "toi": "ho_so", "ho_so": "ho_so",
    "khoanh do": "khoanh_do", "bat giu": "khoanh_do", "danh dau": "khoanh_do", "khoanh_do": "khoanh_do",
    "ve tuong": "ve_tuong", "tro ve": "ve_tuong", "ket": "ve_tuong", "ve_tuong": "ve_tuong",
}


def bo_dau(s):
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.replace("đ", "d").replace("Đ", "D").lower().strip()


def chuan_kieu(raw, idx):
    k = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9_ ]+", " ", bo_dau(raw))).strip()
    if k in KIEU_MAP:
        return KIEU_MAP[k]
    for alias, val in KIEU_MAP.items():
        if alias in k:
            return val
    return "tuong_xe" if idx == 0 else "gap_noi"


def parse_script(text):
    lines = str(text or "").replace("\r", "").split("\n")
    kb = {
        "ten": "Phim cắt dán 3D",
        "giong": "Thiện Minh",
        "nhac": "tram_lang",
        "ti_le": "doc",
        "anh_chinh_slot": "chinh",
        "anh_chinh_tim": "",
        "canh": [],
        "bai": "",
    }
    cur = None
    in_bai = False
    bai_lines = []
    for raw0 in lines:
        raw = raw0.strip()
        if not raw:
            continue
        if re.match(r"^BÀI\s*ĐĂNG\s*:", raw, re.I):
            in_bai = True
            rest = re.sub(r"^BÀI\s*ĐĂNG\s*:", "", raw, flags=re.I).strip()
            if rest:
                bai_lines.append(rest)
            continue
        if in_bai:
            bai_lines.append(raw)
            continue
        if re.match(r"^TÊN\s*:", raw, re.I):
            kb["ten"] = re.sub(r"^TÊN\s*:", "", raw, flags=re.I).strip() or kb["ten"]
            continue
        if re.match(r"^GIỌNG\s*:", raw, re.I):
            kb["giong"] = re.sub(r"^GIỌNG\s*:", "", raw, flags=re.I).strip() or kb["giong"]
            continue
        if re.match(r"^NHẠC\s*:", raw, re.I):
            val = re.sub(r"[^a-z0-9_]+", "_", bo_dau(re.sub(r"^NHẠC\s*:", "", raw, flags=re.I))).strip("_")
            if val:
                kb["nhac"] = val
            continue
        if re.match(r"^(TỈ\s*LỆ|KHUNG)\s*:", raw, re.I):
            val = bo_dau(raw.split(":", 1)[1])
            kb["ti_le"] = "ngang" if ("ngang" in val or "16" in val) else "doc"
            continue
        if re.match(r"^ẢNH\s*CHÍNH\s*:", raw, re.I):
            parts = [x.strip() for x in re.sub(r"^ẢNH\s*CHÍNH\s*:", "", raw, flags=re.I).split("|") if x.strip()]
            for pt in parts:
                m = re.match(r"^\[([a-z0-9_-]+)\]$", pt, re.I)
                if m:
                    kb["anh_chinh_slot"] = m.group(1).lower()
                else:
                    kb["anh_chinh_tim"] = pt
            continue
        if re.match(r"^CẢNH\s*:", raw, re.I):
            parts = [x.strip() for x in re.sub(r"^CẢNH\s*:", "", raw, flags=re.I).split("|") if x.strip()]
            idx = len(kb["canh"])
            cur = {
                "idx": idx,
                "kieu": chuan_kieu(parts[0] if parts else "", idx),
                "nam": "",
                "chu": "",
                "anh_slot": "",
                "tim": "",
                "dam_dong": True,
                "cau": [],
            }
            for pt in parts[1:]:
                if re.match(r"^(NĂM|NHÃN)\s*:", pt, re.I):
                    cur["nam"] = pt.split(":", 1)[1].strip()
                elif re.match(r"^(CHỮ|TỪ\s*KHÓA)\s*:", pt, re.I):
                    cur["chu"] = pt.split(":", 1)[1].strip()
                elif re.match(r"^ẢNH\s*:", pt, re.I):
                    v = pt.split(":", 1)[1].strip()
                    m = re.search(r"\[([a-z0-9_-]+)\]", v, re.I)
                    cur["anh_slot"] = m.group(1).lower() if m else re.sub(r"[^a-z0-9_]+", "", bo_dau(v))
                elif re.match(r"^TÌM\s*:", pt, re.I):
                    cur["tim"] = pt.split(":", 1)[1].strip()
                elif re.match(r"^ĐÁM\s*ĐÔNG\s*:", pt, re.I):
                    v = bo_dau(pt.split(":", 1)[1])
                    cur["dam_dong"] = not ("khong" in v or v in ("0", "tat"))
            if not cur["anh_slot"] and cur["kieu"] not in ("tuong_xe", "ve_tuong"):
                cur["anh_slot"] = f"anh{idx}"
            kb["canh"].append(cur)
            continue
        if cur is None:
            cur = {"idx": 0, "kieu": "tuong_xe", "nam": "", "chu": "", "anh_slot": "", "tim": "", "dam_dong": True, "cau": []}
            kb["canh"].append(cur)
        if re.match(r"^[\[(]\s*lặng\s*[\])]$", raw, re.I):
            cur["cau"].append({"lang": True, "loi": ""})
        else:
            loi = re.sub(r"^KỂ\s*:\s*", "", raw, flags=re.I).strip()
            if loi:
                cur["cau"].append({"lang": False, "loi": loi})

    kb["bai"] = "\n".join(bai_lines).strip()
    kb["canh"] = [c for c in kb["canh"] if c["cau"]]
    for i, c in enumerate(kb["canh"]):
        c["idx"] = i
    return kb


# ---------------- âm thanh giấy & trộn tiếng ----------------
def _paper_sfx(ten):
    import numpy as np
    import dung_phim as D
    sr = D.SR
    if ten == "xe_giay":
        # Tiếng xé giấy giòn rách dài 0.92s + tiếng bóc nhẹ
        d = 0.92
        t = D.t_(d)
        env = np.sin(np.pi * np.linspace(0, 1, len(t))) ** 0.55
        crackle = (0.45 + 0.55 * (np.sin(2 * np.pi * 29 * t) > -0.2)) * (0.6 + 0.4 * np.sin(2 * np.pi * 7.5 * t))
        hi = D.on(d, 1900, 9500) * env * crackle * 0.48
        mid = D.on(d, 650, 2200) * env * 0.22
        thump = np.sin(2 * np.pi * 92 * t) * np.exp(-16 * t) * 0.25
        return hi + mid + thump
    if ten == "dap_giay":
        d = 0.24
        t = D.t_(d)
        return D.on(d, 900, 6200) * np.exp(-28 * t) * 0.42 + np.sin(2 * np.pi * 135 * t) * np.exp(-32 * t) * 0.40
    if ten == "lat_trang":
        d = 0.34
        t = D.t_(d)
        env = np.sin(np.pi * np.linspace(0, 1, len(t))) ** 1.1
        return D.on(d, 1400, 7500) * env * 0.28 + D.on(d, 350, 1200) * env * 0.14
    if ten == "vut_lo":
        d = 0.62
        t = D.t_(d)
        env = np.sin(np.pi * np.linspace(0, 1, len(t))) ** 1.8
        return D.on(d, 220, 2600) * env * 0.36 + np.sin(2 * np.pi * (85 * t + 30 * t * t)) * env * 0.22
    if ten == "khoanh_muc":
        d = 0.44
        t = D.t_(d)
        env = np.sin(np.pi * np.linspace(0, 1, len(t))) ** 0.7
        return D.on(d, 1600, 6800) * env * (0.6 + 0.4 * np.sin(2 * np.pi * 14 * t)) * 0.28 + np.sin(2 * np.pi * 76 * t) * np.exp(-8 * t) * 0.36
    if ten == "chup_den":
        d = 0.22
        t = D.t_(d)
        return D.on(d, 2200, 10000) * np.exp(-35 * t) * 0.36 + D.not_(1480, d, 28) * 0.14
    return D.tieng(ten)


def _save_b64_image(data_url, out_path):
    """Giải mã ảnh người dùng tải lên từ data URL (base64) và kiểm tra ảnh hợp lệ."""
    from PIL import Image
    b64 = str(data_url or "").split(",")[-1].strip()
    if not b64:
        return False
    raw = base64.b64decode(b64)
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".tmp")
    tmp.write_bytes(raw)
    with Image.open(tmp) as im:
        im.verify()
    # Chuyển về PNG nếu có alpha trong suốt, ngược lại lưu JPEG sạch
    with Image.open(tmp) as im:
        if im.mode in ("RGBA", "LA") or ("transparency" in im.info):
            im.convert("RGBA").save(out_path.with_suffix(".png"))
            tmp.unlink(missing_ok=True)
            return str(out_path.with_suffix(".png"))
        im.convert("RGB").save(out_path.with_suffix(".jpg"), quality=93)
        tmp.unlink(missing_ok=True)
        return str(out_path.with_suffix(".jpg"))


def _resolve_photo(slot, query, uploaded, anh_url, raw_dir, used_titles, fallback_title, seed=1, portrait=True):
    """Lấy ảnh theo thứ tự ưu tiên: (1) ảnh người dùng tải lên -> (2) link Wikimedia người dùng chọn -> (3) tự tìm Wikimedia -> (4) ảnh báo cổ dự phòng."""
    import collage
    import commons

    raw_dir = Path(raw_dir)
    raw_dir.mkdir(parents=True, exist_ok=True)
    base_out = raw_dir / f"src_{slot}"

    # 1. Ảnh tải lên từ máy/điện thoại
    if slot and uploaded.get(slot):
        try:
            saved = _save_b64_image(uploaded[slot], base_out)
            if saved:
                log(f"  [{slot}] dùng ảnh tải lên: {os.path.basename(saved)}")
                return saved
        except Exception as e:
            log(f"  [{slot}] lỗi ảnh tải lên ({e}), chuyển sang tìm ảnh...")

    # 2. Link Wikimedia người dùng bấm chọn trên web
    if slot and anh_url.get(slot):
        dst = raw_dir / f"src_{slot}.jpg"
        if commons.download_url(anh_url[slot], dst):
            log(f"  [{slot}] tải ảnh Wikimedia đã chọn")
            return str(dst)

    # 3. Tự tìm từ khóa trên Wikimedia Commons
    if query:
        dst = raw_dir / f"src_{slot}.jpg"
        hit = commons.fetch_for_query(query, dst, used_titles=used_titles)
        if hit:
            log(f"  [{slot}] Wikimedia: {hit[:70]}")
            return str(dst)

    # 4. Ảnh tư liệu báo chí dự phòng (không bao giờ lỗi phim)
    dst = raw_dir / f"src_{slot}_fb.jpg"
    collage.make_fallback_photo(dst, title=fallback_title, seed=seed, portrait=portrait)
    log(f"  [{slot}] dùng ảnh hồ sơ dự phòng")
    return str(dst)


# ---------------- GIAI ĐOẠN 1: GIỌNG ĐỌC + XỬ LÝ ẢNH CẮT GIẤY ----------------
def giong(job, tam, anh_file=None):
    import numpy as np
    from scipy.io import wavfile
    import collage
    import dung_phim as D

    t0 = time.time()
    tam = Path(tam)
    tam.mkdir(parents=True, exist_ok=True)
    tex_dir = tam / "tex"
    raw_dir = tam / "raw"
    tex_dir.mkdir(parents=True, exist_ok=True)
    raw_dir.mkdir(parents=True, exist_ok=True)

    kb = parse_script(job.get("script", ""))
    if not kb["canh"]:
        raise RuntimeError("Kịch bản chưa có cảnh hoặc câu đọc nào. Hãy xem lại kịch bản mẫu.")

    giong_ke = (job.get("giong_ke") or kb["giong"] or "Thiện Minh").strip()
    khung = job.get("khung") if job.get("khung") in ("doc", "ngang") else kb["ti_le"]
    W, H = (1920, 1080) if khung == "ngang" else (1080, 1920)
    chat_luong = job.get("chat_luong") or "nhanh"
    n_samples = int(os.environ.get("N_SAMPLES") or (8 if chat_luong == "dep" else 4))
    phu_de = job.get("phu_de", True) is not False
    kenh = str(job.get("kenh") or "").strip()[:48]

    # Gom toàn bộ câu cần đọc giọng
    loi_list = []
    for sc in kb["canh"]:
        for q in sc["cau"]:
            if not q["lang"]:
                q["voice_idx"] = len(loi_list)
                loi_list.append({"loi": q["loi"], "giong": giong_ke})
    if not loi_list:
        raise RuntimeError("Kịch bản chưa có câu đọc nào để thu giọng.")

    log(f"Phim Cắt dán 3D: {kb['ten']} | {len(kb['canh'])} cảnh | {len(loi_list)} câu | {W}x{H} N={n_samples}")
    wavs, kt = D.doc_giong(loi_list, str(tam))
    dai = [round(len(x) / D.SR, 3) for x in wavs]

    # Tính mốc thời gian từng cảnh, từng câu phụ đề, và từng âm thanh giấy
    cur_t = 0.0
    noi_events = []
    am_events = []
    subs = []
    scenes_out = []

    for i, sc in enumerate(kb["canh"]):
        t_start = round(cur_t, 3)
        lead = 0.55 if i == 0 else 0.45
        cur_t += lead
        line_starts = []
        for q in sc["cau"]:
            if q["lang"]:
                cur_t += 0.95
            else:
                vi = q["voice_idx"]
                ls = round(cur_t, 3)
                le = round(cur_t + dai[vi], 3)
                line_starts.append((ls, le))
                noi_events.append({"t": ls, "vi": vi})
                # Tách câu dài (> 13 từ) thành 2 đoạn phụ đề ngắn dễ đọc, không bị cắt chữ
                txt_l = q["loi"].strip()
                ws_l = txt_l.split()
                if len(ws_l) > 13:
                    # Ưu tiên tách ở dấu phẩy/chấm phẩy gần giữa câu
                    mid = len(txt_l) // 2
                    split_at = -1
                    for m in re.finditer(r"[,;:]\s+", txt_l):
                        if 0.28 * len(txt_l) <= m.end() <= 0.72 * len(txt_l):
                            if split_at < 0 or abs(m.end() - mid) < abs(split_at - mid):
                                split_at = m.end()
                    if split_at > 0:
                        p1, p2 = txt_l[:split_at].strip(), txt_l[split_at:].strip()
                    else:
                        half = len(ws_l) // 2
                        p1, p2 = " ".join(ws_l[:half]), " ".join(ws_l[half:])
                    tm = round(ls + dai[vi] * (len(p1) / max(1, len(p1) + len(p2))), 3)
                    subs.append({"t0": ls, "t1": tm, "text": p1})
                    subs.append({"t0": tm, "t1": round(le + 0.12, 3), "text": p2})
                else:
                    subs.append({"t0": ls, "t1": round(le + 0.12, 3), "text": txt_l})
                cur_t = le + 0.24
        tail = 0.85 if i < len(kb["canh"]) - 1 else 1.1
        cur_t += tail
        t_end = round(cur_t, 3)
        dur = max(2.0, t_end - t_start)
        is_last = i == len(kb["canh"]) - 1
        dive_t = t_end - 0.85

        sc_data = {
            "idx": i,
            "kieu": sc["kieu"],
            "t0": t_start,
            "t1": t_end,
            "dam_dong": sc["dam_dong"],
            "nam": sc["nam"],
            "chu": sc["chu"],
            "anh_slot": sc["anh_slot"],
            "tim": sc["tim"],
        }

        # Gắn mốc âm thanh giấy khớp chính xác với hoạt ảnh trong director.js
        if sc["kieu"] == "tuong_xe":
            t_tear = round(line_starts[1][0] - 0.15, 3) if len(line_starts) >= 2 else round(t_start + dur * 0.42, 3)
            t_tear = max(t_start + 1.1, min(t_end - 1.45, t_tear))
            sc_data["t_tear"] = t_tear
            if sc["nam"]:
                am_events.append({"t": t_start + 0.38, "ten": "dap_giay", "to": 0.65})
            am_events.append({"t": t_tear, "ten": "xe_giay", "to": 0.95})
            if sc["chu"]:
                am_events.append({"t": min(dive_t - 0.55, t_tear + 0.95), "ten": "dap_giay", "to": 0.85})
        elif sc["kieu"] == "manh_ghep":
            am_events.append({"t": t_start + 0.08, "ten": "dap_giay", "to": 0.72})
            am_events.append({"t": t_start + 0.45, "ten": "lat_trang", "to": 0.75})
            am_events.append({"t": t_start + 1.05, "ten": "dap_giay", "to": 0.85})
        elif sc["kieu"] == "ho_so":
            am_events.append({"t": t_start + 0.25, "ten": "lat_trang", "to": 0.65})
            am_events.append({"t": t_start + dur * 0.58, "ten": "chup_den", "to": 0.65})
        elif sc["kieu"] == "khoanh_do":
            am_events.append({"t": t_start + 0.22, "ten": "dap_giay", "to": 0.85})
            am_events.append({"t": t_start + min(0.95, dur * 0.32), "ten": "khoanh_muc", "to": 0.9})
        elif sc["kieu"] == "ve_tuong":
            t_land = t_start + min(1.0, dur * 0.35)
            am_events.append({"t": t_land, "ten": "dap_giay", "to": 0.9})
            am_events.append({"t": t_land + 0.5, "ten": "chup_den", "to": 0.55})
            am_events.append({"t": t_land + 1.4, "ten": "chup_den", "to": 0.5})
        else:  # gap_noi
            am_events.append({"t": t_start + 0.22, "ten": "lat_trang", "to": 0.8})
            am_events.append({"t": t_start + dur * 0.48, "ten": "dap_giay", "to": 0.7})

        if not is_last:
            am_events.append({"t": max(0.0, dive_t + 0.1), "ten": "vut_lo", "to": 0.72})

        scenes_out.append(sc_data)

    total_T = round(cur_t, 3)

    # Trộn tiếng: giọng đọc + SFX giấy + nhạc nền (tự giảm âm lượng dưới giọng đọc)
    N_aud = int(total_T * D.SR)
    vo = np.zeros(N_aud + D.SR * 6, np.float64)
    fx = np.zeros_like(vo)
    for ev in noi_events:
        x = wavs[ev["vi"]]
        i0 = int(ev["t"] * D.SR)
        vo[i0:i0 + len(x)] += x
    for ev in am_events:
        x = _paper_sfx(ev["ten"])
        i0 = max(0, int(ev["t"] * D.SR))
        m = min(len(x), len(fx) - i0)
        if m > 0:
            fx[i0:i0 + m] += x[:m] * ev["to"]

    v_env = np.convolve((np.abs(vo) > 0.01)[::441].astype(float), np.ones(45) / 45, "same")
    T_arr = np.arange(len(vo)) / D.SR
    noi_mask = np.clip(np.interp(T_arr, np.arange(len(v_env)) * 0.01, v_env) * 1.6, 0, 1)

    nhac = (job.get("nhac") or kb["nhac"] or "tram_lang").strip()
    vol = float(job.get("nhac_vol", 42) or 0)
    mu = np.zeros_like(vo)
    nhac_dir = REPO / "engine" / "assets" / "nhac"
    nhac_path = next((nhac_dir / (nhac + e) for e in (".m4a", ".mp3", ".wav", ".ogg", ".aac") if (nhac_dir / (nhac + e)).exists()), None)
    if nhac_path and nhac != "tat" and vol > 0:
        raw_mu = subprocess.run([FF, "-v", "error", "-i", str(nhac_path), "-f", "s16le", "-ac", "1", "-ar", str(D.SR), "-"], capture_output=True).stdout
        if raw_mu:
            m_arr = np.frombuffer(raw_mu, np.int16).astype(np.float64) / 32768.0
            m_arr = m_arr / (np.sqrt((m_arr ** 2).mean()) + 1e-9) * 0.17 * 10 ** ((-14.0 + (vol - 50) * 0.24) / 20)
            mu = np.tile(m_arr, len(mu) // len(m_arr) + 1)[:len(mu)] * (1 - 0.55 * noi_mask)
            k_fade = min(D.SR, len(mu) // 4)
            mu[:k_fade] *= np.linspace(0, 1, k_fade)

    mix_sig = (vo * 1.55 + fx * 0.85 * (1 - 0.22 * noi_mask) + mu)[:N_aud]
    k_end = min(int(1.0 * D.SR), len(mix_sig) // 3)
    mix_sig[-k_end:] *= np.linspace(1, 0, k_end)
    mix_sig = np.tanh(mix_sig)
    wav_path = tam / "tieng.wav"
    wavfile.write(str(wav_path), D.SR, (mix_sig / (np.abs(mix_sig).max() + 1e-9) * 0.9 * 32767).astype(np.int16))
    subprocess.run([FF, "-v", "error", "-y", "-i", str(wav_path), "-af", "loudnorm=I=-15:TP=-1.5", "-ar", "44100", "-c:a", "aac", "-b:a", "160k", str(tam / "tieng.m4a")], check=True)

    # Nạp ảnh tải lên (nếu có) và ảnh Wikimedia đã chọn trên web
    uploaded = {}
    if anh_file and Path(anh_file).exists():
        try:
            uploaded = json.load(open(anh_file, encoding="utf-8"))
        except Exception as e:
            log("Không đọc được file ảnh tải lên:", e)
    anh_url = job.get("anh_url") or {}
    used_titles = set()

    # Tạo bộ nền giấy báo cơ bản
    log("Xử lý giấy báo, halftone, mặt nạ tách nền & chữ cắt báo tiếng Việt...")
    collage.base(tex_dir)

    # 1. Ảnh chính (giữ màu, bị bàn tay xé khỏi tường)
    hero_slot = kb["anh_chinh_slot"] or "chinh"
    hero_q = kb["anh_chinh_tim"] or kb["ten"]
    hero_src = _resolve_photo(hero_slot, hero_q, uploaded, anh_url, raw_dir, used_titles, kb["ten"], seed=1, portrait=True)
    hero_mask = raw_dir / "hero_mask.png"
    m_mode = collage.mask_hero(hero_src, hero_mask)
    hero_w = collage.tear_set(hero_src, hero_mask, tex_dir, pre="hero_", height=1360)
    log(f"  Ảnh chính tách nền ({m_mode}), hero_w={hero_w}")

    # 2. Ảnh & chữ cắt báo tiếng Việt cho từng cảnh
    for i, sc in enumerate(scenes_out):
        if sc["nam"]:
            sc["nam_meta"] = collage.word_vi(sc["nam"], tex_dir, pre=f"w{i}a_", size=300, seed=i * 7 + 1)
        if sc["chu"]:
            sc["chu_meta"] = collage.word_vi(sc["chu"], tex_dir, pre=f"w{i}b_", size=320, seed=i * 7 + 3)

        slot = sc["anh_slot"] or f"anh{i}"
        q = sc["tim"]
        if sc["kieu"] in ("tuong_xe", "ve_tuong"):
            if slot in uploaded or slot in anh_url or q:
                src_extra = _resolve_photo(slot, q, uploaded, anh_url, raw_dir, used_titles, sc["chu"] or kb["ten"], seed=i + 10)
                collage.torn(src_extra, tex_dir, f"sc{i}_scrap", size=680, seed=i + 19)
                sc["scrap_file"] = f"sc{i}_scrap.png"
            continue

        src_img = _resolve_photo(slot, q or sc["chu"] or kb["ten"], uploaded, anh_url, raw_dir, used_titles, sc["chu"] or kb["ten"], seed=i + 20, portrait=(khung == "doc"))
        if sc["kieu"] == "manh_ghep":
            sh_n = collage.shards(src_img, tex_dir, f"sh{i}_", n=10, height=1020, seed=i + 5)
            sc["shards_pre"] = f"sh{i}_"
            sc["shards_n"] = sh_n
            collage.panel(src_img, tex_dir, f"sc{i}_panel", height=960)
            sc["panel_file"] = f"sc{i}_panel.png"
        else:
            collage.panel(src_img, tex_dir, f"sc{i}_panel", height=1060)
            sc["panel_file"] = f"sc{i}_panel.png"
            collage.torn(src_img, tex_dir, f"sc{i}_scrap", size=640, seed=i + 31)
            sc["scrap_file"] = f"sc{i}_scrap.png"

    # Chia khung hình cho tối đa 20 máy chạy song song
    total_frames = max(1, int(round(total_T * FPS)))
    n_jobs = max(1, min(20, -(-total_frames // max(1, int(KHUC * FPS)))))
    moc = [total_frames * k // n_jobs for k in range(n_jobs + 1)]

    # Mốc chụp ảnh bìa đẹp nhất (trên bức tường xé ngay trước khi tay xé)
    t_bia = 1.35
    if scenes_out and scenes_out[0].get("t_tear"):
        t_bia = max(0.7, min(total_T - 0.5, scenes_out[0]["t_tear"] - 0.45))

    du_lieu = {
        "job": {k: job.get(k) for k in ("id", "script", "nhac", "nhac_vol", "giong_ke", "kenh", "khung", "chat_luong", "phu_de")},
        "ten": kb["ten"],
        "bai": kb["bai"],
        "W": W,
        "H": H,
        "FPS": FPS,
        "N": n_samples,
        "khung": khung,
        "phu_de": phu_de,
        "kenh": kenh,
        "T": total_T,
        "t_bia": round(t_bia, 3),
        "hero_w": hero_w,
        "canh": scenes_out,
        "subs": subs,
        "moc": moc,
        "t0": t0,
        "doc_chua_ro": [k["cau"] for k in kt if k["diem"] < 0.8][:20],
        "cau_mat_tieng": [k["cau"] for k in kt if k.get("mat_tieng")][:20],
        "chua_kiem_giong": any(k.get("chua_kiem") for k in kt),
    }
    json.dump(du_lieu, open(tam / "du_lieu.json", "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(list(range(n_jobs)), open(tam / "viec.json", "w"))
    log(f"Chuẩn bị xong sau {time.time() - t0:.0f}s | phim {total_T:.1f}s ({total_frames} khung, chia {n_jobs} phần)")
    return n_jobs


# ---------------- GIAI ĐOẠN 2: DỰNG TỪNG KHÚC HÌNH 3D ----------------
def _start_server(tam):
    tam = Path(tam).resolve()
    web_dir = (O / "web").resolve()
    assets_dir = (O / "assets").resolve()
    font_file = (REPO / "engine" / "assets" / "fonts" / "Montserrat.ttf").resolve()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            p = self.path.split("?", 1)[0].lstrip("/")
            if not p:
                p = "index.html"
            target = None
            if p == "du_lieu.json":
                target = tam / "du_lieu.json"
            elif p == "font.ttf":
                target = font_file
            elif p.startswith("tex/people/"):
                target = assets_dir / "people" / Path(p).name
            elif p == "tex/hand.png":
                target = assets_dir / "hand.png"
            elif p.startswith("tex/"):
                target = tam / "tex" / Path(p).name
            else:
                target = web_dir / Path(p).name

            if not target or not target.exists() or not target.is_file():
                self.send_response(404)
                self.end_headers()
                return
            ext = target.suffix.lower()
            ct = {
                ".html": "text/html; charset=utf-8",
                ".js": "text/javascript; charset=utf-8",
                ".json": "application/json; charset=utf-8",
                ".png": "image/png",
                ".jpg": "image/jpeg",
                ".ttf": "font/ttf",
            }.get(ext, "application/octet-stream")
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ct)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    return srv, port


def _canh_treo():
    m = [time.time(), 180]
    def f():
        while True:
            time.sleep(3)
            if time.time() - m[0] > m[1]:
                log(f"Trình duyệt treo quá {m[1]} giây, tự dừng để thử lại")
                os._exit(3)
    threading.Thread(target=f, daemon=True).start()
    return m


def _launch_browser(p):
    args = ["--ignore-gpu-blocklist", "--force-color-profile=srgb"]
    mt = dict(os.environ)
    if sys.platform == "win32":
        args += ["--use-angle=d3d11", "--enable-gpu"]
        for ch in ("msedge", "chrome", None):
            try:
                return p.chromium.launch(args=args, channel=ch) if ch else p.chromium.launch(args=args)
            except Exception:
                continue
        raise RuntimeError("Không mở được trình duyệt Chromium/Edge trên Windows.")

    mesa = glob.glob("/usr/share/vulkan/icd.d/lvp_icd*.json")
    if os.environ.get("BO_VE") == "egl":
        args += ["--use-angle=gl-egl", "--disable-accelerated-2d-canvas"]
        mt["LIBGL_ALWAYS_SOFTWARE"] = "1"
    elif mesa:
        args += ["--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface", "--disable-accelerated-2d-canvas"]
        mt.update(VK_ICD_FILENAMES=mesa[0], VK_DRIVER_FILES=mesa[0])
    else:
        args += ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    try:
        return p.chromium.launch(args=args, env=mt)
    except Exception:
        return p.chromium.launch(args=args, env=mt, channel="chrome")


def phan(tam, k):
    from playwright.sync_api import sync_playwright

    nhip = _canh_treo()
    tam = Path(tam)
    d = json.load(open(tam / "du_lieu.json", encoding="utf-8"))
    a, c = d["moc"][k], d["moc"][k + 1]
    W, H, fps, n_samples = d["W"], d["H"], d["FPS"], d["N"]
    ra = tam / f"hinh_{k:03d}.mp4"
    t0 = time.time()

    srv, port = _start_server(tam)
    try:
        with sync_playwright() as p:
            b = _launch_browser(p)
            pg = b.new_page(viewport={"width": W, "height": H})
            pg.set_default_timeout(0)
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.on("console", lambda m: log("[3D]", m.text[:260]) if m.type == "error" or "MISSING" in m.text else None)
            url = f"http://127.0.0.1:{port}/index.html?w={W}&h={H}&n={n_samples}&fps={fps}"
            pg.goto(url)
            pg.wait_for_function("() => window.ready === true || !!window.initError", timeout=90000)
            init_err = pg.evaluate("() => window.initError || ''")
            if init_err:
                raise RuntimeError("Lỗi khởi tạo cảnh 3D: " + init_err)

            tmp_mp4 = str(ra) + ".t.mp4"
            ff = subprocess.Popen([
                FF, "-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg",
                "-framerate", str(fps), "-i", "-",
                "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", tmp_mp4,
            ], stdin=subprocess.PIPE)

            for i in range(a, c):
                u = pg.evaluate("t => window.grabFrame(t, 0.93)", i / fps)
                ff.stdin.write(base64.b64decode(u.split(",", 1)[1]))
                nhip[:] = [time.time(), 60]
                if (i - a) % fps == 0:
                    log(f"  khúc {k}: {i - a}/{c - a} khung ({time.time() - t0:.0f}s)")

            nhip[:] = [time.time(), 180]
            ff.stdin.close()
            rc = ff.wait()
            b.close()
            if rc != 0:
                raise RuntimeError(f"FFmpeg trả mã lỗi {rc}")
            if errs:
                raise RuntimeError("Lỗi vẽ 3D: " + errs[0])
            os.replace(tmp_mp4, ra)
    finally:
        srv.shutdown()
        srv.server_close()


# ---------------- GIAI ĐOẠN 3: GHÉP PHIM & ẢNH BÌA ----------------
def ghep(tam, out):
    tam = Path(tam)
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    d = json.load(open(tam / "du_lieu.json", encoding="utf-8"))
    n = len(d["moc"]) - 1
    thieu = [k for k in range(n) if not (tam / f"hinh_{k:03d}.mp4").exists()]
    if thieu:
        raise RuntimeError(f"Thiếu {len(thieu)} khúc hình ({thieu[:5]}), hãy bấm dựng lại.")

    ten = re.sub(r"[^a-z0-9]+", "_", bo_dau(d["ten"])).strip("_")[:50] or "cat_dan_3d"
    if d.get("khung") == "ngang":
        ten += "_16x9"
    ds_file = tam / "ds.txt"
    ds_file.write_text("".join(f"file 'hinh_{k:03d}.mp4'\n" for k in range(n)), encoding="utf-8")
    mp4_out = out / f"{ten}.mp4"
    subprocess.run([
        FF, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(ds_file),
        "-i", str(tam / "tieng.m4a"), "-map", "0:v", "-map", "1:a",
        "-c", "copy", "-shortest", "-movflags", "+faststart", str(mp4_out),
    ], check=True)

    # Trích ảnh bìa sắc nét đúng thời điểm trước khi xé tường
    bia_out = out / "bia.jpg"
    subprocess.run([
        FF, "-v", "error", "-y", "-ss", str(d.get("t_bia", 1.2)), "-i", str(mp4_out),
        "-frames:v", "1", "-q:v", "2", str(bia_out),
    ], check=True)

    return {
        "ok": True,
        "loai": "cat_dan",
        "title": d["ten"],
        "khung": d.get("khung", "doc"),
        "seconds": round(d["T"], 1),
        "file": mp4_out.name,
        "bai": d.get("bai", "")[:3000],
        "doc_chua_ro": d.get("doc_chua_ro", []),
        "cau_mat_tieng": d.get("cau_mat_tieng", []),
        "chua_kiem_giong": bool(d.get("chua_kiem_giong")),
        "phut_dung": round((time.time() - d.get("t0", time.time())) / 60, 1),
        "script": (d.get("job") or {}).get("script", ""),
    }


def ghi(out, info):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    json.dump(info, open(out / "info.json", "w", encoding="utf-8"), ensure_ascii=False)


def loi_(e):
    traceback.print_exc()
    return {
        "ok": False,
        "loai": "cat_dan",
        "error": ("" if isinstance(e, RuntimeError) else "Máy dựng gặp lỗi: ") + str(e)[:400],
    }


if __name__ == "__main__":
    A = sys.argv[1:]
    if not A:
        sys.exit("Thiếu tham số.")
    if A[0] == "--phan":
        phan(A[1], int(A[2]))
        sys.exit()
    try:
        if A[0] == "--giong":
            job = json.load(open(A[1], encoding="utf-8"))
            anh_f = A[3] if len(A) > 3 else None
            giong(job, A[2], anh_file=anh_f)
            sys.exit()
        if A[0] == "--ghep":
            ghi(A[2], ghep(A[1], A[2]))
            sys.exit()
        # Dựng trọn bộ trên 1 máy (cục bộ)
        job = json.load(open(A[0], encoding="utf-8")) if A[0].endswith(".json") else {"script": open(A[0], encoding="utf-8").read()}
        out_dir = Path(A[1])
        anh_f = A[2] if len(A) > 2 else None
        tam_dir = out_dir / "_tam"
        n_jobs = giong(job, tam_dir, anh_file=anh_f)
        for k in range(n_jobs):
            phan(tam_dir, k)
        ghi(out_dir, ghep(tam_dir, out_dir))
    except Exception as e:
        out_target = A[2] if A[0].startswith("--") else A[1]
        ghi(out_target, loi_(e))
        sys.exit(1)
