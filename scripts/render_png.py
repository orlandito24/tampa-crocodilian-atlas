#!/usr/bin/env python3
"""Render a static, print-quality heat map PNG (no browser needed).

Stitches Esri Dark Gray tiles, computes a Gaussian density surface from the
iNaturalist records and overlays documented incidents + top risk zones.
"""
import json, math, os, sys, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "atlas-tampa-sightings.png")
CACHE = os.path.join(DATA, "tiles")

Z = 12
N = 2 ** Z
BB = dict(s=26.95, n=28.55, w=-82.95, e=-81.95)
TILE = 256


def lon2x(lon):
    return (lon + 180.0) / 360.0 * TILE * N


def lat2y(lat):
    s = math.sin(math.radians(lat))
    return (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * TILE * N


def mpp(lat):
    return 156543.03392 * math.cos(math.radians(lat)) / N


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 500:
        return
    req = urllib.request.Request(url, headers={"User-Agent": "lizard-sightings-research/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=40) as r, open(path, "wb") as f:
                f.write(r.read())
            return
        except Exception:
            if attempt == 3:
                raise
            import time
            time.sleep(1 + attempt)


BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"


def stitch(kind, x0, x1, y0, y1):
    tx0, tx1 = int(x0 // TILE), int(x1 // TILE)
    ty0, ty1 = int(y0 // TILE), int(y1 // TILE)
    W, H = (tx1 - tx0 + 1) * TILE, (ty1 - ty0 + 1) * TILE
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    jobs = []
    d = os.path.join(CACHE, str(Z))
    os.makedirs(d, exist_ok=True)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            p = os.path.join(d, f"{kind}_{tx}_{ty}.img")
            url = (BASE if kind == "base" else REF).format(z=Z, x=tx, y=ty)
            jobs.append((url, p, tx - tx0, ty - ty0))

    def work(j):
        url, p, dx, dy = j
        try:
            fetch(url, p)
            im = Image.open(p).convert("RGBA")
            canvas.paste(im, (dx * TILE, dy * TILE))
        except Exception as e:
            print("  tile failed", dx, dy, e, file=sys.stderr)

    with ThreadPoolExecutor(max_workers=16) as ex:
        list(ex.map(work, jobs))
    return canvas


def build_lut():
    """intensity 0-255 -> RGBA"""
    stops = [(0.00, (16, 58, 80)), (0.18, (23, 95, 116)), (0.36, (36, 167, 149)),
             (0.54, (159, 210, 63)), (0.72, (255, 194, 71)), (0.88, (255, 122, 47)),
             (1.00, (255, 45, 45))]
    def col(t):
        for i in range(len(stops) - 1):
            a, ca = stops[i]; b, cb = stops[i + 1]
            if a <= t <= b:
                f = (t - a) / (b - a)
                return tuple(int(ca[k] + (cb[k] - ca[k]) * f) for k in range(3))
        return stops[-1][1]
    lut = []
    for v in range(256):
        t = (v / 255.0) ** 0.72
        r, g, b = col(t)
        a = 0 if v < 8 else int(246 * min(1.0, (v / 255.0) ** 0.62))
        lut.append((r, g, b, a))
    return lut


def dashed_ellipse(draw, cx, cy, rx, ry, color, width=2, dash=9, gap=7):
    import math as m
    per = m.pi * (3 * (rx + ry) - m.sqrt((3 * rx + ry) * (rx + 3 * ry)))
    steps = max(24, int(per / (dash + gap)))
    for i in range(steps):
        if i % 2:
            continue
        a0 = 2 * m.pi * i / steps
        a1 = 2 * m.pi * (i + 1) / steps
        draw.line([(cx + rx * m.cos(a0), cy + ry * m.sin(a0)),
                   (cx + rx * m.cos(a1), cy + ry * m.sin(a1))], fill=color, width=width)


def main():
    # strip the JS wrapper
    text = open(os.path.join(ROOT, "site", "data.js")).read()
    data = json.loads(text[text.index("=") + 1: text.rindex(";")])

    x0, x1 = lon2x(BB["w"]), lon2x(BB["e"])
    y0, y1 = lat2y(BB["n"]), lat2y(BB["s"])
    W, H = int(round(x1 - x0)), int(round(y1 - y0))
    print(f"canvas {W}x{H} at z{Z}")

    base = stitch("base", x0, x1, y0, y1)
    from PIL import ImageEnhance
    base = ImageEnhance.Brightness(base).enhance(0.92)
    labels = stitch("ref", x0, x1, y0, y1)
    ox, oy = x0 - (int(x0 // TILE) * TILE), y0 - (int(y0 // TILE) * TILE)
    base = base.crop((ox, oy, ox + W, oy + H))
    labels = labels.crop((ox, oy, ox + W, oy + H))

    # ---------- density surface ----------
    dens = Image.new("L", (W, H), 0)
    dr = ImageDraw.Draw(dens)
    pts = [p for p in data["points"]
           if BB["s"] <= p[0] <= BB["n"] and BB["w"] <= p[1] <= BB["e"]]
    print("points in poster:", len(pts))
    for p in pts:
        px = lon2x(p[1]) - x0
        py = lat2y(p[0]) - y0
        dr.ellipse([px - 2.2, py - 2.2, px + 2.2, py + 2.2], fill=255)

    dens = dens.filter(ImageFilter.GaussianBlur(34))

    hist = dens.histogram()
    peak = max(i for i, v in enumerate(hist) if v)
    print("density peak", peak)
    scale = 255.0 / max(6, peak * 0.58)
    dens = dens.point(lambda v: int(min(255, v * scale)))
    lut = build_lut()

    def channel(idx):
        return dens.point(lambda v: lut[v][idx])

    heat = Image.merge("RGBA", (channel(0), channel(1), channel(2), channel(3)))

    out = Image.alpha_composite(base, heat)
    labels = ImageEnhance.Brightness(labels).enhance(1.22)
    out = Image.alpha_composite(out, labels)
    draw = ImageDraw.Draw(out, "RGBA")

    # ---------- zones ----------
    F = "/usr/share/fonts/TTF/DejaVuSans.ttf"
    FB = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"
    FM = "/usr/share/fonts/TTF/DejaVuSansMono.ttf"
    f_num = ImageFont.truetype(FB, 15)
    f_small = ImageFont.truetype(F, 15)
    f_lab = ImageFont.truetype(F, 16)

    m = mpp(27.8)
    top = [z for z in data["zones"] if z["in_map"]][:8]
    colors = {"extreme": (255, 77, 77), "high": (255, 182, 72),
              "moderate": (201, 217, 74), "low": (70, 224, 189)}
    for idx, z in enumerate(top, 1):
        cx = lon2x(z["lon"]) - x0
        cy = lat2y(z["lat"]) - y0
        r = z["radius_km"] * 1000 / m
        c = colors.get(z["level"], (255, 255, 255))
        dashed_ellipse(draw, cx, cy, r, r, c + (150,), width=2)
        # number badge
        bx, by = cx + r * 0.72, cy - r * 0.72
        draw.ellipse([bx - 13, by - 13, bx + 13, by + 13], fill=(8, 14, 20, 235),
                     outline=c + (255,), width=2)
        tw = draw.textlength(str(idx), font=f_num)
        draw.text((bx - tw / 2, by - 9), str(idx), font=f_num, fill=(240, 248, 250, 255))

    # ---------- incidents ----------
    for i in data["incidents"]:
        if not (BB["s"] <= i["lat"] <= BB["n"] and BB["w"] <= i["lon"] <= BB["e"]):
            continue
        px = lon2x(i["lon"]) - x0
        py = lat2y(i["lat"]) - y0
        if i.get("era") == "older":
            draw.ellipse([px - 8, py - 8, px + 8, py + 8], outline=(160, 176, 186, 235), width=2)
            continue
        if i["severity"] == "fatal":
            draw.ellipse([px - 20, py - 20, px + 20, py + 20], fill=(255, 60, 60, 36))
            draw.ellipse([px - 13, py - 13, px + 13, py + 13], fill=(255, 60, 60, 70))
            draw.ellipse([px - 11, py - 11, px + 11, py + 11], fill=(255, 255, 255, 240))
            draw.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(255, 45, 45, 255))
        else:
            col = (255, 182, 72) if i["severity"] == "major" else (255, 214, 10)
            draw.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(255, 255, 255, 220))
            draw.ellipse([px - 5.5, py - 5.5, px + 5.5, py + 5.5], fill=col + (255,))

    # ---------- crocodiles ----------
    for p in data["points"]:
        if p[3] != 1:
            continue
        if not (BB["s"] <= p[0] <= BB["n"] and BB["w"] <= p[1] <= BB["e"]):
            continue
        px = lon2x(p[1]) - x0
        py = lat2y(p[0]) - y0
        d = 9
        draw.polygon([(px, py - d), (px + d, py), (px, py + d), (px - d, py)],
                     fill=(70, 224, 189, 255), outline=(6, 35, 31, 255), width=2)

    # ---------- legend card ----------
    LW, LH = 566, 560
    lx, ly = 44, H - LH - 44
    card = Image.new("RGBA", (LW, LH), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle([0, 0, LW - 1, LH - 1], 18, fill=(8, 15, 21, 234),
                         outline=(255, 255, 255, 38), width=1)
    cd.text((30, 26), "CROCODILIAN SIGHTING ATLAS", font=ImageFont.truetype(FB, 25),
            fill=(233, 240, 245, 255))
    cd.text((30, 60), "TAMPA BAY  ·  2010—2026 SIGHTINGS · 2021—26 ATTACKS",
            font=ImageFont.truetype(FM, 12), fill=(120, 145, 158, 255))

    st = [(f"{len(pts):,}", "SIGHTINGS"), (str(data["meta"]["incidents"]), "ATTACKS"),
          (str(data["meta"]["fatal"]), "DEATHS"), (str(data["meta"]["major"]), "INJURED")]
    for k, (num, lab) in enumerate(st):
        sx = 30 + k * 130
        cd.text((sx, 96), num, font=ImageFont.truetype(FB, 30),
                fill=(255, 77, 77, 255) if lab == "DEATHS" else (233, 240, 245, 255))
        cd.text((sx, 132), lab, font=ImageFont.truetype(FM, 11), fill=(110, 132, 145, 255))

    # gradient bar driven by the same LUT as the heat
    gy = 170
    for x in range(506):
        v = int(255 * (x / 505.0))
        r, g, b, _ = lut[v]
        cd.line([(30 + x, gy), (30 + x, gy + 11)], fill=(r, g, b, 255))
    cd.text((30, gy + 17), "SPARSE", font=ImageFont.truetype(FM, 10), fill=(95, 115, 130, 255))
    tw = cd.textlength("DENSE", font=ImageFont.truetype(FM, 10))
    cd.text((536 - tw, gy + 17), "DENSE", font=ImageFont.truetype(FM, 10), fill=(95, 115, 130, 255))

    # zone list
    yy = 216
    cd.text((30, yy), "HIGHEST-RISK ZONES", font=ImageFont.truetype(FM, 11), fill=(110, 132, 145, 255))
    yy += 22
    for idx, z in enumerate(top[:6], 1):
        c = colors.get(z["level"], (255, 255, 255))
        cd.ellipse([30, yy + 3, 44, yy + 17], outline=c + (255,), width=2)
        t = str(idx)
        tw = cd.textlength(t, font=ImageFont.truetype(FB, 11))
        cd.text((37 - tw / 2, yy + 2), t, font=ImageFont.truetype(FB, 11), fill=(240, 248, 250, 255))
        name = z["name"]
        if len(name) > 41:
            name = name[:39] + "…"
        cd.text((56, yy), name, font=f_lab, fill=(223, 232, 238, 255))
        cd.text((56, yy + 17), f"{z['obs']} sightings · {z['area']} · risk {round(z['score'])}",
                font=ImageFont.truetype(FM, 11), fill=(120, 145, 158, 255))
        yy += 34

    # marker key
    ky = yy + 8
    cd.ellipse([32, ky, 48, ky + 16], fill=(255, 255, 255, 235))
    cd.ellipse([36, ky + 4, 44, ky + 12], fill=(255, 45, 45, 255))
    cd.text((58, ky - 1), "fatal attack", font=ImageFont.truetype(FM, 11), fill=(190, 205, 214, 255))
    cd.ellipse([196, ky + 2, 210, ky + 16], fill=(255, 182, 72, 255))
    cd.text((218, ky - 1), "serious injury", font=ImageFont.truetype(FM, 11), fill=(190, 205, 214, 255))
    cd.polygon([(384, ky + 9), (393, ky), (402, ky + 9), (393, ky + 18)],
               fill=(70, 224, 189, 255), outline=(6, 35, 31, 255), width=1)
    cd.text((410, ky - 1), "crocodile", font=ImageFont.truetype(FM, 11), fill=(190, 205, 214, 255))

    cd.text((30, ky + 28), "Hollow rings = earlier attacks (1973–2020).",
            font=ImageFont.truetype(FM, 10), fill=(110, 132, 145, 255))
    cd.text((30, ky + 44), "Off map east: Tiger Creek — 1 fatal, 1 serious (2025).",
            font=ImageFont.truetype(FM, 10), fill=(110, 132, 145, 255))
    cd.text((30, LH - 42), "Data: iNaturalist research-grade observations · FWC bite records · press",
            font=ImageFont.truetype(FM, 10), fill=(95, 115, 130, 255))
    cd.text((30, LH - 26), "Basemap © Esri, HERE, Garmin, © OpenStreetMap contributors",
            font=ImageFont.truetype(FM, 10), fill=(95, 115, 130, 255))

    out.alpha_composite(card, (lx, ly))

    # ---------- save ----------
    final = out.convert("RGB")
    target_w = 2200
    final = final.resize((target_w, int(H * target_w / W)), Image.LANCZOS)
    final.save(OUT, optimize=True)
    print("wrote", OUT, final.size, f"{os.path.getsize(OUT)/1024/1024:.1f} MB")


if __name__ == "__main__":
    main()
