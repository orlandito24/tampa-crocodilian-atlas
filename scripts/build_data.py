#!/usr/bin/env python3
"""Build site/data.js from the iNaturalist records + curated incidents.

Map window: Tampa Bay & west-central Florida (Sarasota/Englewood north to
Citrus County).
"""
import json, math, os, datetime, collections

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
SITE = os.path.join(ROOT, "site")

BBOX = {"south": 26.95, "west": -82.95, "north": 28.55, "east": -81.95}
# Zone list is slightly wider than the view so the northern/eastern ones behave.
R = 6371.0

def hav(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*R*math.asin(math.sqrt(a))

ZONES = [
    ("Lettuce Lake Park & Hillsborough River", "Tampa", 28.0740, -82.3740, 2.2,
     "Boardwalk park over the Hillsborough River floodplain — the densest sighting cluster in Florida, recorded on 700+ separate days since 2010."),
    ("Lake Maggiore & Boyd Hill", "St. Petersburg", 27.7225, -82.6575, 1.9,
     "Urban lake chain with continuous shoreline access and a nature preserve at the south end."),
    ("Sawgrass Lake Park", "St. Petersburg", 27.8360, -82.6730, 1.5,
     "Boardwalk through a cypress swamp; alligators routinely bask within metres of the walkway."),
    ("McKay Creek & Walsingham", "Largo", 27.8880, -82.8080, 2.3,
     "Canal linking Ridgecrest and Taylor lakes. Scene of the 13'8\" fatal attack in Sept 2023; brushy, partly unfenced banks."),
    ("Taylor Park / Taylor Lake", "Largo", 27.9017, -82.8062, 1.2,
     "Disc-golf park around a shallow lake: a bite in 2020 and a fatal attack in May 2022."),
    ("Lake Tarpon & John Chesnut Sr. Park", "Palm Harbor", 28.0950, -82.7180, 2.6,
     "Large lake with park shoreline; Florida's northernmost confirmed American crocodile records sit here, alongside alligator incidents in Palm Harbor (2021, 2025)."),
    ("Cliff Stephens Park", "Clearwater", 27.9740, -82.7226, 1.6,
     "Disc-golf park pond where an 11-foot gator bit a man wading for a disc in 2018."),
    ("Lake Thonotosassa", "Thonotosassa", 28.0608, -82.2791, 2.2,
     "Large shallow lake; a swimmer was critically injured on the north shore in Aug 2022."),
    ("Hillsborough River, Temple Terrace", "Temple Terrace", 28.0347, -82.3712, 1.6,
     "Residential riverfront. A woman was attacked off her dock on 4 July 2024; a 10'8\" gator was removed."),
    ("Hillsborough River State Park", "Thonotosassa", 28.1500, -82.2350, 3.5,
     "Rapids and floodplain forest upstream of the city; canoes and bank fishing put people at the waterline."),
    ("New Tampa / Flatwoods", "Tampa", 28.0900, -82.3200, 4.5,
     "Preserve and creek network north-east of the city with steady reports."),
    ("Myakka River State Park", "Sarasota", 27.2413, -82.2935, 9.5,
     "Wild river floodplain and state park; dense sightings and the May 2021 diver attack just downstream."),
    ("Lake Manatee / Myakka City", "Manatee", 27.4747, -82.2089, 5.0,
     "Reservoir with fish camps and swimming access; a man lost his arm here in July 2022."),
    ("Lakewood Ranch (Del Webb)", "Manatee", 27.4126, -82.3612, 2.4,
     "Retirement-community retention ponds. A 77-year-old was severely bitten beside a pond in Sept 2022."),
    ("Boca Royale, Englewood", "Sarasota", 26.9934, -82.3703, 2.2,
     "Golf-course ponds; an 80-year-old was killed while gardening at the water's edge in July 2022."),
    ("Edward Medard Park", "Plant City", 27.9250, -82.1601, 1.8,
     "Reservoir park with boardwalks; a visitor was airlifted after a bite in Feb 2023."),
    ("Weeki Wachee Preserve", "Hernando", 28.4895, -82.6443, 4.5,
     "Coastal preserve where swimming is prohibited; a child was bitten on a sandbar in Sept 2026."),
    ("Warm Mineral Springs / North Port", "Sarasota", 27.0475, -82.2623, 3.2,
     "Springs and roadside ponds; a man was badly bitten after mistaking a gator for a dog in June 2022."),
]

def main():
    obs = json.load(open(os.path.join(DATA, "observations.json")))["records"]
    inc = json.load(open(os.path.join(DATA, "incidents.json")))["incidents"]
    sig = json.load(open(os.path.join(DATA, "signals.json")))["signals"]

    pts = []
    for r in obs:
        if r["captive"] or r["obscured"]:
            continue
        if r["accuracy_m"] and r["accuracy_m"] > 500:
            continue
        if not (BBOX["south"] <= r["lat"] <= BBOX["north"] and BBOX["west"] <= r["lon"] <= BBOX["east"]):
            continue
        y = int(r["observed_on"][:4]) if r["observed_on"] else 0
        pts.append((r["lat"], r["lon"], y, 1 if r["taxon"] == "crocodile" else 0))

    by_year = collections.Counter(p[2] for p in pts)
    print("points in map window:", len(pts), dict(sorted(by_year.items())))

    zones = []
    for name, area, lat, lon, rad, blurb in ZONES:
        nearby = [p for p in pts if hav(lat, lon, p[0], p[1]) <= rad]
        dates = set()
        last = ""
        for p in nearby:
            pass
        # need dates: recompute from obs (pts lost them) -> build index
        zones.append({"name": name, "area": area, "lat": lat, "lon": lon,
                      "radius_km": rad, "blurb": blurb,
                      "obs": len(nearby),
                      "croc": sum(1 for p in nearby if p[3] == 1)})

    # attach date stats
    for z in zones:
        inr = [r for r in obs if (not r["captive"] and not r["obscured"])
               and hav(z["lat"], z["lon"], r["lat"], r["lon"]) <= z["radius_km"]]
        z["dates"] = len({r["observed_on"] for r in inr})
        z["obs"] = len(inr)
        z["last_seen"] = max((r["observed_on"] for r in inr), default="")
        z["incidents"] = []

    # assign each incident to exactly one zone: the nearest one whose radius
    # (plus a small tolerance) contains it.
    pairs = []
    for i in inc:
        for zi, z in enumerate(zones):
            d = hav(z["lat"], z["lon"], i["lat"], i["lon"])
            if d <= z["radius_km"] + 0.8:
                pairs.append((d, zi, i["id"]))
    pairs.sort()
    assigned = set()
    for d, zi, iid in pairs:
        if iid in assigned:
            continue
        assigned.add(iid)
        zones[zi]["incidents"].append(iid)

    sev = {i["id"]: i["severity"] for i in inc}
    for z in zones:
        fatal = sum(1 for i in z["incidents"] if sev[i] == "fatal")
        major = sum(1 for i in z["incidents"] if sev[i] == "major")
        minor = sum(1 for i in z["incidents"] if sev[i] == "minor")
        z["fatal"] = fatal
        z["major"] = major
        z["minor"] = minor
        density = min(1.0, math.log1p(z["dates"]) / math.log1p(700))
        score = density * 55 + min(45, fatal * 30 + major * 11 + minor * 5)
        z["score"] = round(min(100, score), 1)
        z["level"] = ("extreme" if z["score"] >= 72 else "high" if z["score"] >= 52
                      else "moderate" if z["score"] >= 32 else "low")
        z["in_map"] = (BBOX["south"] <= z["lat"] <= BBOX["north"]
                       and BBOX["west"] <= z["lon"] <= BBOX["east"])

    zones.sort(key=lambda z: -z["score"])
    print("\nzone ranking:")
    for z in zones:
        print(f"  {z['score']:5.1f} {z['level']:<8} {z['obs']:5d} obs ({z['dates']:3d} days) "
              f"F{z['fatal']}/M{z['major']}  {z['name']}")

    for i in inc:
        i["in_map"] = (BBOX["south"] <= i["lat"] <= BBOX["north"]
                       and BBOX["west"] <= i["lon"] <= BBOX["east"])
        i.setdefault("era", "recent")

    for g in sig:
        g["in_map"] = (BBOX["south"] <= g["lat"] <= BBOX["north"]
                       and BBOX["west"] <= g["lon"] <= BBOX["east"])

    croc_records = sum(1 for r in obs if r["taxon"] == "crocodile")

    croc_sites = [
        {"name": "Lake Tarpon", "area": "Palm Harbor / Tarpon Springs", "lat": 28.1150, "lon": -82.7300,
         "note": "Northern limit of the American crocodile's Gulf-coast range. Confirmed individuals, including an adult male that held territory here for about a year; FWC logged crocodile reports in Pinellas in 2021 and 2022."},
        {"name": "Sarasota Bay", "area": "Sarasota", "lat": 27.3300, "lon": -82.5450,
         "note": "Occasional individuals recorded in the bay and barrier-island canals; not a breeding population."},
        {"name": "Lemon Bay", "area": "Englewood", "lat": 26.9600, "lon": -82.3600,
         "note": "Historically important crocodile waterway on the Gulf coast, with repeated records since the 1950s."},
    ]

    data = {
        "meta": {
            "generated": datetime.date.today().isoformat(),
            "window": "2010-01-01 to present",
            "bbox": BBOX,
            "source": "iNaturalist research-grade observations (CC) + FWC bite records + press reports",
            "obs_total": len(pts),
            "obs_alligator": sum(1 for p in pts if p[3] == 0),
            "obs_crocodile": 0,
            "croc_records": croc_records,
            "croc_sites": len(croc_sites),
            "obs_recent": sum(1 for p in pts if p[2] >= 2021),
            "incidents": sum(1 for i in inc if i["era"] == "recent"),
            "incidents_older": sum(1 for i in inc if i["era"] == "older"),
            "fatal": sum(1 for i in inc if i["era"] == "recent" and i["severity"] == "fatal"),
            "major": sum(1 for i in inc if i["era"] == "recent" and i["severity"] == "major"),
            "signals": len(sig),
            "signals_by_type": {t: sum(1 for g in sig if g["type"] == t)
                                for t in ("sign", "advisory", "removal", "social")},
        },
        "by_year": dict(sorted(by_year.items())),
        "points": [[round(p[0], 5), round(p[1], 5), p[2], p[3]] for p in pts],
        "zones": zones,
        "crocSites": croc_sites,
        "signals": sig,
        "incidents": inc,
    }

    out = os.path.join(SITE, "data.js")
    with open(out, "w") as f:
        f.write("window.ATLAS = ")
        json.dump(data, f, separators=(",", ":"))
        f.write(";\n")
    print(f"\nwrote {out} ({os.path.getsize(out)/1024:.0f} KB)")

if __name__ == "__main__":
    main()
