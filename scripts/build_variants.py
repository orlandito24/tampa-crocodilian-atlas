#!/usr/bin/env python3
"""Assemble the OpenLayers and MapLibre variants.

The sidebar/search/metrics code is shared with the Leaflet app; only the map
engine block and the wiring block are swapped. This keeps the three releases
behaviourally identical without maintaining three copies of the UI.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
SRC = open(os.path.join(SITE, "app.js")).read()

MAP_M = "  /* ---------------------------------------------------------------- map */"
STATS_M = "  /* -------------------------------------------------------------- stats */"
HEAT_M = "  /* --------------------------------------------------------------- heat */"
LISTS_M = "  /* ------------------------------------------------------------- lists */"
TOG_M = "  /* ---------------------------------------------------------- toggles */"

head = SRC[:SRC.index(MAP_M)]
stats = SRC[SRC.index(STATS_M):SRC.index(HEAT_M)]
ui = SRC[SRC.index(LISTS_M):SRC.index(TOG_M)]

# --- make the UI engine-agnostic -------------------------------------------------
start = ui.index("  function openZonePopup(z) {")
end = ui.index("  function choose(o) {")
ui = ui[:start] + ui[end:]

ui = ui.replace(
    "        var b = L.latLngBounds([[o.extent[3], o.extent[0]], [o.extent[1], o.extent[2]]]);",
    "        var b = { s: o.extent[3], w: o.extent[0], n: o.extent[1], e: o.extent[2] };")

old_zone_click = '''        var layer = null;
        zoneLayer.eachLayer(function (l) {
          if (l.getLatLng && Math.abs(l.getLatLng().lat - z.lat) < 1e-6 &&
              Math.abs(l.getLatLng().lng - z.lon) < 1e-6) layer = l;
        });
        if (layer) setTimeout(function () { layer.openPopup(); }, 950);'''
assert old_zone_click in ui
ui = ui.replace(old_zone_click, "        setTimeout(function () { openZonePopup(z); }, 950);")

old_inc_click = '''          setTimeout(function () {
            incLayer.eachLayer(function (l) {
              var ll = l.getLatLng();
              if (Math.abs(ll.lat - i.lat) < 1e-6 && Math.abs(ll.lng - i.lon) < 1e-6) l.openPopup();
            });
          }, 950);'''
assert old_inc_click in ui
ui = ui.replace(old_inc_click, "          setTimeout(function () { openIncidentPopup(i); }, 950);")

old_place = '''      if (placeMarker) map.removeLayer(placeMarker);
      placeMarker = L.circleMarker([o.lat, o.lon], {
        radius: 7, color: "#0a1219", weight: 2, fillColor: "#46e0bd", fillOpacity: 1
      }).addTo(map);
      placeMarker.bindPopup(
        '<div class="pop-kicker">Search result</div><h3 class="pop-title">' + esc(o.title) +
        '</h3><div class="pop-loc">' + esc(o.sub) + "</div>"
      ).openPopup();'''
assert old_place in ui
ui = ui.replace(old_place, "      placeMarker = engDropPlace(o);")

for key, out in (("ol", "openlayers"), ("ml", "maplibre")):
    def part(name):
        return open(os.path.join(SITE, "engines", f"{key}_{name}.js")).read().rstrip() + "\n\n"
    combined = head + part("map") + stats + part("layers") + ui + part("wiring") + "})();\n"
    dest = os.path.join(SITE, out, "app.js")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w") as f:
        f.write(combined)
    print("wrote", dest, len(combined.splitlines()), "lines")
