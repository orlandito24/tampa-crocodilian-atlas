  /* ------------------------------------------------ heat + vector layers */
  var year = 0;
  function inFilter(y) {
    if (year === 0) return true;
    if (year === -1) return y <= 2020;
    return y === year;
  }

  var heatData = { type: "FeatureCollection", features: [] };
  function drawHeat() {
    var fs = [];
    D.points.forEach(function (p) {
      if (!inFilter(p[2])) return;
      fs.push({
        type: "Feature",
        properties: { w: p[3] ? 0.2 : 0.12 },
        geometry: { type: "Point", coordinates: [p[1], p[0]] }
      });
    });
    heatData.features = fs;
    if (map.getSource("heat")) map.getSource("heat").setData(heatData);
  }

  var incidentById = {};
  D.incidents.forEach(function (i) { incidentById[i.id] = i; });

  function zonePopup(z) {
    var incs = z.incidents.map(function (id) { return incidentById[id]; }).filter(Boolean);
    var incHtml = incs.length
      ? '<div class="pop-body"><strong style="color:#e9f0f5">Attacks in this zone</strong><br>' +
        incs.map(function (i) {
          return "• " + esc(i.name) + " — " + niceDate(i.date) +
            ' <span class="badge ' + i.severity + '">' + i.severity.toUpperCase() + "</span>";
        }).join("<br>") + "</div>"
      : "";
    return (
      '<div class="pop-kicker">Risk zone · ' + z.level + "</div>" +
      '<h3 class="pop-title">' + esc(z.name) + "</h3>" +
      '<div class="pop-loc">' + esc(z.area) + " · radius " + z.radius_km + " km</div>" +
      '<div class="pop-stats">' +
        "<div><b>" + fmt.format(z.obs) + "</b>sightings</div>" +
        "<div><b>" + z.dates + "</b>distinct days</div>" +
        "<div><b>" + z.fatal + "</b>deaths</div>" +
      "</div>" +
      '<div class="pop-body">' + esc(z.blurb) + "</div>" + incHtml
    );
  }

  function incPopup(i) {
    var src = i.sources.map(function (s) {
      return '<a href="' + s.url + '" target="_blank" rel="noopener">' + esc(s.title) + "</a>";
    }).join("");
    var bits = [];
    if (i.age) bits.push("<div><b>" + i.age + "</b>age</div>");
    if (i.gator) bits.push("<div><b>" + esc(i.gator) + "</b>alligator</div>");
    bits.push("<div><b>" + esc(i.county) + "</b>county</div>");
    return (
      '<div class="pop-kicker">' + esc(i.county) + " · " + niceDate(i.date) + "</div>" +
      '<h3 class="pop-title">' + esc(i.name) +
        '<span class="badge ' + i.severity + '">' + i.severity.toUpperCase() + "</span></h3>" +
      '<div class="pop-loc">' + esc(i.location) + "</div>" +
      '<div class="pop-stats">' + bits.join("") + "</div>" +
      '<div class="pop-body">' + esc(i.summary) + "</div>" +
      '<div class="pop-src">' + src + "</div>"
    );
  }

  var SIGNAL_LABEL = {
    sign: "WARNING SIGN", advisory: "OFFICIAL ADVISORY",
    removal: "GATOR REMOVED", social: "PUBLIC REPORT"
  };

  function signalPopup(g) {
    var src = g.sources.map(function (x) {
      return '<a href="' + x.url + '" target="_blank" rel="noopener">' + esc(x.title) + "</a>";
    }).join("");
    return (
      '<div class="pop-kicker">' + (SIGNAL_LABEL[g.type] || "SIGNAL") + " · " + esc(g.confidence) +
        " confidence</div>" +
      '<h3 class="pop-title">' + esc(g.title) + "</h3>" +
      '<div class="pop-loc">' + esc(g.place) + " · " + niceDate(g.date) + "</div>" +
      '<div class="pop-body">' + esc(g.summary) + "</div>" +
      '<div class="pop-src">' + src + "</div>"
    );
  }

  function circlePoly(lat, lon, km, steps) {
    steps = steps || 64;
    var coords = [];
    var R = 6371;
    var lat1 = lat * Math.PI / 180, lon1 = lon * Math.PI / 180, d = km / R;
    for (var i = 0; i <= steps; i++) {
      var a = 2 * Math.PI * i / steps;
      var lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(a));
      var lon2 = lon1 + Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(lat1),
        Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
      coords.push([lon2 * 180 / Math.PI, lat2 * 180 / Math.PI]);
    }
    return coords;
  }

  var zoneData = { type: "FeatureCollection", features: [] };
  function drawZones() {
    var fs = [];
    D.zones.forEach(function (z) {
      if (!z.in_map) return;
      fs.push({
        type: "Feature",
        properties: { level: z.level, popup: zonePopup(z) },
        geometry: { type: "Polygon", coordinates: [circlePoly(z.lat, z.lon, z.radius_km)] }
      });
    });
    zoneData.features = fs;
    if (map.getSource("zones")) map.getSource("zones").setData(zoneData);
  }

  var incData = { type: "FeatureCollection", features: [] };
  function drawIncidents() {
    incData.features = D.incidents.map(function (i) {
      return {
        type: "Feature",
        properties: { sev: i.severity, era: i.era, popup: incPopup(i) },
        geometry: { type: "Point", coordinates: [i.lon, i.lat] }
      };
    });
    if (map.getSource("inc")) map.getSource("inc").setData(incData);
  }

  var crocData = { type: "FeatureCollection", features: [] };
  function drawCrocs() {
    crocData.features = D.crocSites.map(function (c) {
      return {
        type: "Feature",
        properties: {
          popup: '<div class="pop-kicker">American crocodile · approximate</div>' +
            '<h3 class="pop-title">' + esc(c.name) + "</h3>" +
            '<div class="pop-loc">' + esc(c.area) + "</div>" +
            '<div class="pop-body">' + esc(c.note) + "</div>" +
            '<div class="pop-body" style="color:#8ba0ad">Exact coordinates are withheld: iNaturalist obscures locations for this federally threatened species.</div>'
        },
        geometry: { type: "Point", coordinates: [c.lon, c.lat] }
      };
    });
    if (map.getSource("crocs")) map.getSource("crocs").setData(crocData);
  }

  var signalData = { type: "FeatureCollection", features: [] };
  function drawSignals() {
    signalData.features = D.signals.map(function (g) {
      return {
        type: "Feature",
        properties: { type: g.type, popup: signalPopup(g) },
        geometry: { type: "Point", coordinates: [g.lon, g.lat] }
      };
    });
    if (map.getSource("signals")) map.getSource("signals").setData(signalData);
  }

  var popup = new maplibregl.Popup({ maxWidth: "320px", offset: 12, closeButton: true });
  function showPopup(lon, lat, html) {
    popup.setLngLat([lon, lat]).setHTML(html).addTo(map);
  }
  function openZonePopup(z) { showPopup(z.lon, z.lat, zonePopup(z)); }
  function openIncidentPopup(i) { showPopup(i.lon, i.lat, incPopup(i)); }
  function openSignalPopup(g) { showPopup(g.lon, g.lat, signalPopup(g)); }

  var placeMarker = null;
  function engDropPlace(o) {
    if (placeMarker) placeMarker.remove();
    placeMarker = new maplibregl.Marker({ color: "#46e0bd" }).setLngLat([o.lon, o.lat]).addTo(map);
    showPopup(o.lon, o.lat,
      '<div class="pop-kicker">Search result</div><h3 class="pop-title">' + esc(o.title) +
      '</h3><div class="pop-loc">' + esc(o.sub) + "</div>");
    return placeMarker;
  }

  function flyToView(target, zoom, opts) {
    var dur = (opts && opts.duration ? opts.duration : 1) * 1000;
    if (target && typeof target === "object" && !Array.isArray(target) && "s" in target) {
      map.fitBounds([[target.w, target.s], [target.e, target.n]], {
        padding: 50, maxZoom: (opts && opts.maxZoom) || 15, duration: dur
      });
    } else {
      map.flyTo({ center: [target[1], target[0]], zoom: zoom, duration: dur });
    }
  }

  /* build GL layers once the style is ready */
  function bindPopupLayer(id) {
    map.on("click", id, function (e) {
      var f = e.features && e.features[0];
      if (f) showPopup(e.lngLat.lng, e.lngLat.lat, f.properties.popup);
    });
    map.on("mouseenter", id, function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, function () { map.getCanvas().style.cursor = ""; });
  }

  map.on("load", function () {
    map.addSource("heat", { type: "geojson", data: heatData });
    map.addLayer({
      id: "heat", type: "heatmap", source: "heat",
      paint: {
        "heatmap-weight": ["get", "w"],
        "heatmap-intensity": 0.75,
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 22, 13, 30],
        "heatmap-opacity": 0.9,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
          0, "rgba(16,58,80,0)", 0.2, "#175f74", 0.4, "#24a795",
          0.55, "#9fd23f", 0.72, "#ffc247", 0.88, "#ff7a2f", 1, "#ff2d2d"]
      }
    });
    map.addLayer({ id: "labels", type: "raster", source: "labels" });

    map.addSource("zones", { type: "geojson", data: zoneData });
    map.addLayer({
      id: "zones-fill", type: "fill", source: "zones",
      paint: {
        "fill-color": ["match", ["get", "level"],
          "extreme", "#ff4d4d", "high", "#ffb648", "moderate", "#c9d94a", "#46e0bd"],
        "fill-opacity": 0.09
      }
    });
    map.addLayer({
      id: "zones-line", type: "line", source: "zones",
      paint: {
        "line-color": ["match", ["get", "level"],
          "extreme", "#ff4d4d", "high", "#ffb648", "moderate", "#c9d94a", "#46e0bd"],
        "line-width": 1.3, "line-dasharray": [2, 2], "line-opacity": 0.85
      }
    });

    map.addSource("inc", { type: "geojson", data: incData });
    map.addLayer({
      id: "inc", type: "circle", source: "inc",
      paint: {
        "circle-color": ["match", ["get", "sev"],
          "fatal", "#ff4d4d", "major", "#ffb648", "minor", "#ffd60a", "#7f95a3"],
        "circle-opacity": ["case", ["==", ["get", "era"], "older"], 0.18, 1],
        "circle-radius": ["match", ["get", "sev"], "fatal", 7, "major", 6, "minor", 5, 4],
        "circle-stroke-color": "#0a1219", "circle-stroke-width": 1.4
      }
    });

    map.addSource("signals", { type: "geojson", data: signalData });
    map.addLayer({
      id: "signals", type: "circle", source: "signals",
      paint: {
        "circle-color": ["match", ["get", "type"],
          "sign", "#ffb648", "advisory", "#ff8a3d", "removal", "#c084fc", "#46e0bd"],
        "circle-radius": ["match", ["get", "type"], "sign", 6, "advisory", 6, "removal", 5, 4.5],
        "circle-stroke-color": "#06110f", "circle-stroke-width": 1.6
      }
    });

    map.addSource("crocs", { type: "geojson", data: crocData });
    map.addLayer({
      id: "crocs", type: "circle", source: "crocs",
      paint: {
        "circle-color": "#46e0bd", "circle-radius": 6,
        "circle-stroke-color": "#06231f", "circle-stroke-width": 2
      }
    });

    ["zones-fill", "inc", "signals", "crocs"].forEach(bindPopupLayer);
  });
