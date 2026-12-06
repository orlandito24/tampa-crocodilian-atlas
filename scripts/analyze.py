#!/usr/bin/env python3
"""Analyse iNaturalist records: grid density, named hotspots, seasonality,
data-quality flags. Writes data/analysis.json and prints a report.
"""
import json, os, math, collections, datetime

HERE = os.path.dirname(__file__)
D = os.path.join(HERE, "..", "data")
src = json.load(open(os.path.join(D, "observations.json")))
recs = src["records"]

alls = [r for r in recs if r["taxon"] == "alligator"]
cros = [r for r in recs if r["taxon"] == "crocodile"]
caim = [r for r in recs if r["taxon"] == "caiman"]

print(f"records: {len(recs)}  alligator={len(alls)} crocodile={len(cros)} caiman={len(caim)}")
print(f"obscured: {sum(r['obscured'] for r in alls)}  captive: {sum(r['captive'] for r in alls)}")
print(f"research grade: {sum(r['quality']=='research' for r in alls)}")

# ---- grid density (0.01 deg ~ 1.1 km) ----
def cell(r, s=0.01):
    return (math.floor(r["lat"]/s)*s, math.floor(r["lon"]/s)*s)

cnt = collections.Counter()
for r in alls:
    if r["captive"] or r["obscured"]:
        continue
    cnt[cell(r)] += 1

places = collections.Counter()
for r in alls:
    if r["place"]:
        places[r["place"].strip()] += 1

print("\n--- top named places (place_guess) ---")
for p, n in places.most_common(30):
    print(f"{n:5d}  {p}")

print("\n--- top 1km grid cells ---")
# nearest named place for each top cell
named = [(p, n) for p, n in places.items() if n >= 3]
for (la, lo), n in cnt.most_common(30):
    # crude nearest: use any record in cell to get a place label
    labels = collections.Counter(
        r["place"] for r in alls if cell(r) == (la, lo) and r["place"])
    label = labels.most_common(1)[0][0] if labels else "?"
    print(f"{n:5d}  {la:.2f},{lo:.2f}  {label}")

# ---- counts by year / month ----
by_year = collections.Counter(r["observed_on"][:4] for r in alls if r["observed_on"])
by_month = collections.Counter(int(r["observed_on"][5:7]) for r in alls
                               if r["observed_on"] and len(r["observed_on"]) >= 7)
print("\nby year:", dict(sorted(by_year.items())))
print("by month:", dict(sorted(by_month.items())))

# ---- simple 1km KDE for risk scoring (Gaussian, sigma ~1.5 km) ----
def kde_score(lat, lon, sigma_km=1.6, years=5):
    """weighted sighting count around a point; recent years weigh more"""
    s = 0.0
    kx = 111.0 * math.cos(math.radians(lat))
    for r in alls:
        if r["captive"] or r["obscured"]:
            continue
        dy = (r["lat"] - lat) * 111.0
        dx = (r["lon"] - lon) * kx
        d2 = dx*dx + dy*dy
        if d2 > (4*sigma_km)**2:
            continue
        w = 1.0
        if r["observed_on"]:
            yr = int(r["observed_on"][:4])
            w = 0.6 + 0.1 * (yr - 2021)   # 0.6 .. 1.1
        s += w * math.exp(-d2/(2*sigma_km*sigma_km))
    return s

# top 40 cells rescored
cells = []
for (la, lo), n in cnt.most_common(400):
    la_c, lo_c = la + 0.005, lo + 0.005
    cells.append({"lat": round(la_c, 5), "lon": round(lo_c, 5),
                  "count": n, "score": round(kde_score(la_c, lo_c), 1)})
cells.sort(key=lambda c: -c["score"])

print("\n--- top scored cells (KDE x recency) ---")
for c in cells[:25]:
    print(f"score {c['score']:6.1f}  n={c['count']:3d}  {c['lat']:.3f},{c['lon']:.3f}")

croc_detail = [{"date": r["observed_on"], "lat": r["lat"], "lon": r["lon"],
                "place": r["place"], "url": r["url"], "accuracy_m": r["accuracy_m"]}
               for r in cros]
print("\n--- crocodile records ---")
for c in sorted(croc_detail, key=lambda x: x["date"] or ""):
    print(f"{c['date']}  {c['lat']:.4f},{c['lon']:.4f}  {c['place']}")

out = {
    "generated": datetime.date.today().isoformat(),
    "totals": {"all": len(recs), "alligator": len(alls), "crocodile": len(cros),
               "caiman": len(caim),
               "obscured": sum(r["obscured"] for r in alls),
               "captive": sum(r["captive"] for r in alls)},
    "by_year": dict(sorted(by_year.items())),
    "by_month": dict(sorted(by_month.items())),
    "top_places": places.most_common(60),
    "top_cells": cells[:120],
    "crocodiles": sorted(croc_detail, key=lambda x: x["date"] or ""),
}
json.dump(out, open(os.path.join(D, "analysis.json"), "w"), indent=1)
print("\nwrote data/analysis.json")
