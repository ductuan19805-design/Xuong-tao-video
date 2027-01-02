# -*- coding: utf-8 -*-
"""Tìm và tải ảnh công cộng từ Wikimedia Commons (kèm dự phòng Wikipedia PageImages khi CirrusSearch bận).
Không cần cài curl hay khóa API; tự chờ nhịp lịch sự tránh lỗi cirrussearch-too-busy-error."""
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path
from PIL import Image

UA = "XuongKeChuyen/1.0 (https://github.com/ductuan19805-design/Xuong-tao-video; paper-collage)"
_LAST_SEARCH = 0.0


def _http_get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _parse_commons_pages(data):
    pages = (data.get("query") or {}).get("pages") or {}
    out = []
    for p in sorted(pages.values(), key=lambda x: x.get("index", 999)):
        infos = p.get("imageinfo") or []
        if not infos:
            continue
        i = infos[0]
        mime = (i.get("mime") or "").lower()
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        w, h = int(i.get("width") or 0), int(i.get("height") or 0)
        if w < 420 or h < 320:
            continue
        ratio = w / max(1, h)
        if ratio > 3.2 or ratio < 0.32:
            continue
        title = str(p.get("title") or "")
        low = title.lower()
        if any(bad in low for bad in ("logo", "icon", "flag_of", "coat_of_arms", "diagram", "map_of", "signature")):
            continue
        url = i.get("thumburl") or i.get("url")
        if not url:
            continue
        lic = ((i.get("extmetadata") or {}).get("LicenseShortName") or {}).get("value") or ""
        out.append({
            "title": title[5:] if title.startswith("File:") else title,
            "width": w,
            "height": h,
            "url": url,
            "license": lic,
        })
    return out


def search_wikipedia_images(query, limit=8):
    """Dự phòng siêu nhanh qua Wikipedia PageImages khi Wikimedia Commons báo too-busy."""
    q = str(query or "").strip()
    if not q:
        return []
    params = urllib.parse.urlencode({
        "action": "query",
        "generator": "search",
        "gsrsearch": q,
        "gsrlimit": min(12, max(4, int(limit))),
        "prop": "pageimages",
        "pithumbsize": 1200,
        "pilicense": "any",
        "format": "json",
    })
    raw = _http_get("https://en.wikipedia.org/w/api.php?" + params, timeout=25)
    data = json.loads(raw.decode("utf-8", errors="replace"))
    if data.get("error"):
        return []
    pages = (data.get("query") or {}).get("pages") or {}
    out = []
    for p in sorted(pages.values(), key=lambda x: x.get("index", 999)):
        th = p.get("thumbnail") or {}
        url = th.get("source")
        w, h = int(th.get("width") or 0), int(th.get("height") or 0)
        if not url or w < 380 or h < 280:
            continue
        low = (url + " " + str(p.get("pageimage") or "")).lower()
        if any(bad in low for bad in (".svg", "logo", "icon", "flag_of", "coat_of_arms", "map_of")):
            continue
        out.append({
            "title": str(p.get("pageimage") or p.get("title") or "wikipedia"),
            "width": w,
            "height": h,
            "url": url,
            "license": "Wikipedia",
        })
    return out


def search_commons(query, limit=12):
    global _LAST_SEARCH
    q = str(query or "").strip()
    if not q:
        return []
    params = urllib.parse.urlencode({
        "action": "query",
        "generator": "search",
        "gsrsearch": q,
        "gsrnamespace": 6,
        "gsrlimit": min(20, max(4, int(limit))),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": 1200,
        "iiextmetadatafilter": "LicenseShortName",
        "format": "json",
    })
    for attempt in range(3):
        wait = 4.2 - (time.time() - _LAST_SEARCH)
        if wait > 0:
            time.sleep(wait)
        _LAST_SEARCH = time.time()
        try:
            raw = _http_get("https://commons.wikimedia.org/w/api.php?" + params, timeout=25)
            data = json.loads(raw.decode("utf-8", errors="replace"))
        except Exception:
            if attempt < 2:
                time.sleep(4.0)
                continue
            return []
        err = data.get("error")
        if err:
            code = str(err.get("code") or "")
            if "busy" in code or "ratelimit" in code:
                time.sleep(5.5 + attempt * 3.0)
                continue
            return []
        return _parse_commons_pages(data)
    return []


def download_url(url, out_path, timeout=40):
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(2):
        try:
            data = _http_get(url, timeout=timeout)
            if len(data) < 4000:
                continue
            tmp = out_path.with_suffix(out_path.suffix + ".tmp")
            tmp.write_bytes(data)
            with Image.open(tmp) as im:
                im.verify()
            tmp.replace(out_path)
            return True
        except Exception:
            if attempt == 0:
                time.sleep(2.0)
    return False


def fetch_for_query(query, out_path, used_titles=None):
    """Tìm và tải 1 ảnh đẹp từ Wikimedia Commons (dự phòng sang Wikipedia PageImages nếu Commons bận)."""
    q = str(query or "").strip()
    if not q:
        return None
    if q.startswith("https://") and ("wikimedia.org/" in q):
        if download_url(q, out_path):
            return q
        return None
    if q.startswith("File:"):
        fname = urllib.parse.quote(q[5:].strip())
        url = f"https://commons.wikimedia.org/wiki/Special:FilePath/{fname}?width=1400"
        if download_url(url, out_path):
            return q[5:].strip()
        return None

    used = used_titles if used_titles is not None else set()
    words = [w for w in q.split() if len(w) >= 2]
    queries = [q]
    if len(words) > 2:
        queries.append(" ".join(words[:2]))
    if len(words) >= 2:
        longest1 = max(words, key=len)
        if longest1 not in queries:
            queries.append(longest1)

    for subq in queries:
        items = search_commons(subq, limit=10)
        if not items:
            try:
                items = search_wikipedia_images(subq, limit=8)
            except Exception:
                items = []
        for item in items:
            if item["title"] in used:
                continue
            if download_url(item["url"], out_path):
                used.add(item["title"])
                return item["title"]
    return None
