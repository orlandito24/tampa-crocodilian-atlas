#!/usr/bin/env python3
"""Fetch geolocated crocodilian observations from iNaturalist for the
Tampa Bay / west-central Florida region, 2021-01-01 onward.

iNaturalist refuses pagination beyond 10,000 results per query, so the
search is split into yearly windows.

Output: data/observations.json
"""
import json, time, urllib.parse, urllib.request, urllib.error, os, sys

BASE = "https://api.inaturalist.org/v1/observations"
OUT = os.path.join(os.path.dirname(__file__), "..", "data")
UA = "lizard-sightings-research/1.0 (+https://www.inaturalist.org)"

BBOX = dict(swlat=26.95, swlng=-83.00, nelat=28.60, nelng=-81.90)
WINDOWS = [(f"{y}-01-01", f"{y}-12-31") for y in range(2010, 2027)]

TAXA = {"alligator": 26159, "crocodile": 26085, "caiman": 116517}


def fetch(taxon_id, d1, d2, page):
    q = dict(taxon_id=taxon_id, d1=d1, d2=d2,
             nelat=BBOX["nelat"], nelng=BBOX["nelng"],
             swlat=BBOX["swlat"], swlng=BBOX["swlng"],
             per_page=200, page=page,
             order_by="observed_on", order="desc")
    url = BASE + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    delay = 5
    for attempt in range(7):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if attempt < 6:
                time.sleep(delay)
                delay = min(delay * 2, 90)
                continue
            raise
        except Exception:
            if attempt < 6:
                time.sleep(delay)
                delay = min(delay * 2, 90)
                continue
            raise


def normalise(o, name):
    geo = o.get("geojson") or {}
    c = geo.get("coordinates")
    if not c or len(c) < 2:
        return None
    return {
        "id": o.get("id"), "taxon": name,
        "scientific": (o.get("taxon") or {}).get("name"),
        "common": (o.get("taxon") or {}).get("preferred_common_name"),
        "observed_on": o.get("observed_on"),
        "lat": round(float(c[1]), 6), "lon": round(float(c[0]), 6),
        "accuracy_m": o.get("positional_accuracy"),
        "place": o.get("place_guess"),
        "quality": o.get("quality_grade"),
        "obscured": bool(o.get("obscured")),
        "captive": bool(o.get("captive")),
        "url": f"https://www.inaturalist.org/observations/{o.get('id')}",
        "photo": ((o.get("photos") or [{}])[0] or {}).get("url"),
    }


def main():
    os.makedirs(OUT, exist_ok=True)
    records, stats = [], {}
    for name, tid in TAXA.items():
        stats[name] = {}
        for d1, d2 in WINDOWS:
            page, got, total = 1, 0, None
            while True:
                data = fetch(tid, d1, d2, page)
                if total is None:
                    total = data.get("total_results", 0)
                    if total:
                        print(f"[{name}] {d1[:4]}: {total}")
                results = data.get("results", [])
                if not results:
                    break
                for o in results:
                    r = normalise(o, name)
                    if r:
                        records.append(r)
                        got += 1
                if len(results) < 200 or page * 200 >= total or page >= 50:
                    break
                page += 1
                time.sleep(0.5)
            stats[name][d1[:4]] = got
            time.sleep(0.5)

    seen, uniq = set(), []
    for r in records:
        if r["id"] in seen:
            continue
        seen.add(r["id"])
        uniq.append(r)
    uniq.sort(key=lambda r: (r["observed_on"] or "", r["id"]))

    with open(os.path.join(OUT, "observations.json"), "w") as f:
        json.dump({"bbox": BBOX, "since": "2010-01-01",
                   "generated": time.strftime("%Y-%m-%d"),
                   "stats": stats, "count": len(uniq), "records": uniq}, f)
    print(json.dumps(stats, indent=2))
    print("wrote", len(uniq), "records")


if __name__ == "__main__":
    main()
