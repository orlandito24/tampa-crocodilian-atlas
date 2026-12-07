/* Crocodilian Sighting Atlas — map logic */
(function () {
  "use strict";

  var D = window.ATLAS;
  var fmt = new Intl.NumberFormat("en-US");
  var HOME = { center: [27.88, -82.52], zoom: 9.5 };

  var LEVEL_COLOR = {
    extreme: "#ff4d4d",
    high: "#ffb648",
    moderate: "#c9d94a",
    low: "#46e0bd"
  };
  var SEV_COLOR = { fatal: "#ff4d4d", major: "#ffb648", minor: "#ffd60a" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function niceDate(iso) {
    if (!iso) return "";
    var p = iso.split("-");
    var m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return (+p[2] || "") + " " + (m[+p[1] - 1] || "") + " " + p[0];
  }

  /* ---------------------------------------------------------- MapLibre GL */
  var ESRI = "https://services.arcgisonline.com/ArcGIS/rest/services/";
  var map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        dark: {
          type: "raster", tileSize: 256, maxzoom: 16,
          tiles: [ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"],
          attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors"
        },
        sat: {
          type: "raster", tileSize: 256, maxzoom: 19,
          tiles: [ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics"
        },
        sentinel: {
          type: "raster", tileSize: 256, maxzoom: 17,
          tiles: ["https://tiles.maps.eox.at/wmts?layer=s2cloudless-2025_3857&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}"],
          attribution: "Sentinel-2 cloudless 2025 &copy; EOX (modified Copernicus data)"
        },
        labels: {
          type: "raster", tileSize: 256, maxzoom: 16,
          tiles: [ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"],
          attribution: ""
        }
      },
      layers: [
        { id: "dark", type: "raster", source: "dark" },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } },
        { id: "sentinel", type: "raster", source: "sentinel", layout: { visibility: "none" } }
      ]
    },
    center: [HOME.center[1], HOME.center[0]],
    zoom: HOME.zoom,
    minZoom: 8,
    maxZoom: 18,
    attributionControl: false,
    dragRotate: false
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
  map.touchZoomRotate.disableRotation();

  /* -------------------------------------------------------------- stats */
  var totalFatal = D.meta.fatal;
  var totalMajor = D.meta.major;

  function stat(n, label, cls) {
    return '<div class="stat ' + (cls || "") + '"><b>' + n + "</b><span>" + label + "</span></div>";
  }
  var statsEl = document.getElementById("stats");
  statsEl.innerHTML =
    stat(fmt.format(D.meta.obs_total), "sightings · 2010–26") +
    stat(D.meta.incidents, "attacks · 2021–26") +
    stat(totalFatal, "deaths", "danger") +
    stat(totalMajor, "serious injuries");

  document.getElementById("built").textContent = D.meta.generated;
  document.getElementById("incCount").textContent =
    D.meta.incidents + " recent · " + D.meta.incidents_older + " earlier";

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

  /* ------------------------------------------------------------- lists */
  var zoneList = document.getElementById("zoneList");
  var visibleZones = 10;

  function renderZones() {
    zoneList.innerHTML = "";
    D.zones.forEach(function (z, idx) {
      var li = document.createElement("li");
      li.className = "zone";
      li.dataset.level = z.level;
      li.dataset.i = idx;
      if (idx >= visibleZones) li.style.display = "none";
      li.innerHTML =
        '<div class="zone-top">' +
          '<span class="rank">' + String(idx + 1).padStart(2, "0") + "</span>" +
          "<h3>" + esc(z.name) + "</h3>" +
          '<span class="score">' + Math.round(z.score) + "</span>" +
        "</div>" +
        '<div class="bar"><i style="width:' + Math.max(4, z.score) + '%"></i></div>' +
        '<div class="zone-meta">' + fmt.format(z.obs) + " sightings · " +
          (z.fatal ? z.fatal + " fatal · " : "") +
          (z.major ? z.major + " injured · " : "") +
          esc(z.area) + "</div>";
      li.addEventListener("click", function () {
        document.querySelectorAll(".zone.active").forEach(function (e) { e.classList.remove("active"); });
        li.classList.add("active");
        flyToView([z.lat, z.lon], z.radius_km > 6 ? 10 : 12, { duration: 0.9 });
        setTimeout(function () { openZonePopup(z); }, 950);
      });
      zoneList.appendChild(li);
    });

    if (D.zones.length > visibleZones) {
      var more = document.createElement("button");
      more.className = "chip";
      more.style.marginTop = "6px";
      more.textContent = "Show all " + D.zones.length + " zones";
      more.addEventListener("click", function () {
        zoneList.querySelectorAll(".zone").forEach(function (e) { e.style.display = ""; });
        more.remove();
      });
      zoneList.appendChild(more);
    }
  }

  var incidentList = document.getElementById("incidentList");
  function renderIncidents() {
    incidentList.innerHTML = "";
    var seenOlder = false;
    D.incidents.slice().sort(function (a, b) { return b.date.localeCompare(a.date); })
      .forEach(function (i) {
        if (i.era === "older" && !seenOlder) {
          seenOlder = true;
          var head = document.createElement("li");
          head.className = "log-head";
          head.textContent = "Earlier records · pre-2021";
          incidentList.appendChild(head);
        }
        var li = document.createElement("li");
        li.className = "inc";
        li.innerHTML =
          '<span class="dot ' + i.severity + '"></span>' +
          "<div><b>" + esc(i.name) + "</b><small>" + esc(i.location) + " · " + esc(i.county) + "</small></div>" +
          '<span class="yr">' + i.date.slice(0, 4) + "</span>";
        li.addEventListener("click", function () {
          flyToView([i.lat, i.lon], 13, { duration: 0.9 });
          setTimeout(function () { openIncidentPopup(i); }, 950);
        });
        incidentList.appendChild(li);
      });
  }

  var signalList = document.getElementById("signalList");
  function renderSignals() {
    if (!signalList) return;
    signalList.innerHTML = "";
    D.signals.slice().sort(function (a, b) { return b.date.localeCompare(a.date); })
      .forEach(function (g) {
        var li = document.createElement("li");
        li.className = "inc signal-row";
        li.innerHTML =
          '<span class="sig-dot ' + g.type + '"></span>' +
          "<div><b>" + esc(g.title) + "</b><small>" + esc(g.place) + " · " +
          (SIGNAL_LABEL[g.type] || g.type).toLowerCase() + "</small></div>" +
          '<span class="yr">' + g.date.slice(0, 4) + "</span>";
        li.addEventListener("click", function () {
          flyToView([g.lat, g.lon], 14, { duration: 0.9 });
          setTimeout(function () { openSignalPopup(g); }, 1000);
        });
        signalList.appendChild(li);
      });
    var c = document.getElementById("signalCount");
    if (c) c.textContent = D.signals.length + " records";
  }

  /* ------------------------------------------------------ year filter */
  var yearChips = document.getElementById("yearChips");
  var badge = document.getElementById("yearBadge");
  var note = document.getElementById("yearNote");
  var years = Object.keys(D.by_year).map(Number).filter(function (y) { return y >= 2021; });
  var olderCount = D.points.filter(function (p) { return p[2] <= 2020; }).length;

  function countFor(y) {
    if (y === 0) return D.meta.obs_total;
    if (y === -1) return olderCount;
    return D.by_year[y] || 0;
  }

  function updateBadge() {
    var n = countFor(year);
    badge.textContent = year === 0 ? "2010 — 2026" : year === -1 ? "2010 — 2020" : String(year);
    badge.classList.toggle("live", year !== 0);
    note.textContent = fmt.format(n) + " sightings";
    statsEl.firstElementChild.firstElementChild.textContent = fmt.format(n);
  }

  function setYear(v) {
    year = v;
    yearChips.querySelectorAll(".chip").forEach(function (c) {
      var on = +c.dataset.year === v;
      c.classList.toggle("on", on);
      c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    drawHeat();
    document.querySelectorAll("#yearChart .bar").forEach(function (b) {
      b.classList.toggle("on", +b.dataset.year === v);
    });
  }

  function chip(label, value) {
    var b = document.createElement("button");
    b.className = "chip" + (value === year ? " on" : "");
    b.textContent = label;
    b.setAttribute("aria-pressed", value === year ? "true" : "false");
    b.addEventListener("click", function () { setYear(value); });
    b.dataset.year = value;
    return b;
  }
  yearChips.appendChild(chip("All", 0));
  years.forEach(function (y) { yearChips.appendChild(chip(String(y), y)); });
  yearChips.appendChild(chip("2010–20", -1));

  /* -------------------------------------------------------------- tabs */
  function showView(name) {
    document.querySelectorAll(".tab").forEach(function (t) {
      var on = t.dataset.view === name;
      t.classList.toggle("on", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.getElementById("view-explore").hidden = name !== "explore";
    document.getElementById("view-metrics").hidden = name !== "metrics";
    document.querySelector(".panel-body").scrollTop = 0;
  }
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () { showView(t.dataset.view); });
  });

  /* ------------------------------------------------------------ search */
  var qEl = document.getElementById("q");
  var resEl = document.getElementById("results");
  var clearEl = document.getElementById("clearQ");
  var placeMarker = null;
  var suggestions = [], selIdx = -1, seq = 0, timer = null, controller = null;

  var LOCAL = [];
  D.zones.forEach(function (z) {
    LOCAL.push({
      kind: "zone", title: z.name, sub: z.area + " · risk " + Math.round(z.score),
      lat: z.lat, lon: z.lon, zoom: z.radius_km > 6 ? 10 : 12, zone: z
    });
  });
  D.incidents.forEach(function (i) {
    LOCAL.push({
      kind: "incident", title: i.name,
      sub: i.location + " · " + niceDate(i.date),
      lat: i.lat, lon: i.lon, zoom: 13, incident: i
    });
  });
  D.signals.forEach(function (g) {
    LOCAL.push({
      kind: "signal", title: g.title,
      sub: g.place + " · " + (SIGNAL_LABEL[g.type] || g.type),
      lat: g.lat, lon: g.lon, zoom: 14, signal: g
    });
  });

  function localMatches(q) {
    q = q.toLowerCase();
    return LOCAL.filter(function (o) {
      return (o.title + " " + o.sub).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 4);
  }

  var ZOOM_BY_TYPE = {
    country: 5, state: 7, region: 8, county: 10, city: 11, town: 12, village: 13,
    municipality: 12, suburb: 13, borough: 12, neighbourhood: 14, quarter: 14,
    residential: 14, locality: 12, park: 14, garden: 14, water: 12, bay: 12,
    river: 13, road: 14, house: 16, address: 16
  };

  function renderResults() {
    if (!suggestions.length) { resEl.hidden = true; resEl.innerHTML = ""; return; }
    resEl.innerHTML = "";
    suggestions.forEach(function (o, idx) {
      var d = document.createElement("div");
      d.className = "result" + (idx === selIdx ? " sel" : "");
      d.setAttribute("role", "option");
      d.innerHTML =
        '<span class="ico ' + o.kind + '"></span>' +
        "<div><b>" + esc(o.title) + "</b><small>" + esc(o.sub) + "</small></div>";
      d.addEventListener("mousedown", function (e) { e.preventDefault(); choose(o); });
      d.addEventListener("mouseenter", function () {
        selIdx = idx;
        resEl.querySelectorAll(".result").forEach(function (r, k) {
          r.classList.toggle("sel", k === idx);
        });
      });
      resEl.appendChild(d);
    });
    resEl.hidden = false;
  }

  function choose(o) {
    qEl.value = o.title;
    clearEl.classList.add("show");
    resEl.hidden = true;
    selIdx = -1;

    if (o.kind === "zone") {
      flyToView([o.lat, o.lon], o.zoom, { duration: 1.0 });
      setTimeout(function () { openZonePopup(o.zone); }, 1050);
    } else if (o.kind === "incident") {
      flyToView([o.lat, o.lon], o.zoom, { duration: 1.0 });
      setTimeout(function () { openIncidentPopup(o.incident); }, 1050);
    } else if (o.kind === "signal") {
      flyToView([o.lat, o.lon], o.zoom, { duration: 1.0 });
      setTimeout(function () { openSignalPopup(o.signal); }, 1050);
    } else {
      if (o.extent && o.extent.length === 4) {
        var b = { s: o.extent[3], w: o.extent[0], n: o.extent[1], e: o.extent[2] };
        flyToView(b, null, { padding: [50, 50], maxZoom: 15, duration: 1.0 });
      } else {
        flyToView([o.lat, o.lon], ZOOM_BY_TYPE[o.type] || 13, { duration: 1.0 });
      }
      placeMarker = engDropPlace(o);
    }
    qEl.blur();
  }

  function runSearch() {
    var q = qEl.value.trim();
    selIdx = -1;
    if (q.length < 2) { suggestions = []; renderResults(); return; }

    var loc = localMatches(q);
    suggestions = loc.slice();
    renderResults();

    if (controller) controller.abort();
    controller = new AbortController();
    var mine = ++seq;
    var url = "https://photon.komoot.io/api/?q=" + encodeURIComponent(q) +
      "&limit=6&lang=en&lat=27.88&lon=-82.52";

    fetch(url, { signal: controller.signal })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (mine !== seq) return;
        var places = (data.features || []).map(function (f) {
          var p = f.properties || {};
          if (p.countrycode && p.countrycode !== "US") return null;
          var sub = [p.city || p.county, p.state].filter(Boolean).join(", ");
          return {
            kind: "place",
            title: p.name || p.street || p.city || "Place",
            sub: sub || p.country || "",
            lat: f.geometry.coordinates[1],
            lon: f.geometry.coordinates[0],
            extent: p.extent,
            type: p.osm_value || p.type || ""
          };
        }).filter(Boolean).slice(0, 5);
        suggestions = loc.concat(places);
        renderResults();
      })
      .catch(function () { /* offline: local results already shown */ });
  }

  qEl.addEventListener("input", function () {
    clearEl.classList.toggle("show", qEl.value.length > 0);
    clearTimeout(timer);
    timer = setTimeout(runSearch, 320);
  });
  qEl.addEventListener("focus", function () {
    if (suggestions.length) renderResults();
  });
  qEl.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selIdx = Math.min(suggestions.length - 1, selIdx + 1);
      renderResults();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selIdx = Math.max(0, selIdx - 1);
      renderResults();
    } else if (e.key === "Enter") {
      if (suggestions.length) { e.preventDefault(); choose(suggestions[selIdx < 0 ? 0 : selIdx]); }
    } else if (e.key === "Escape") {
      resEl.hidden = true;
      qEl.blur();
    }
  });
  clearEl.addEventListener("click", function () {
    qEl.value = "";
    clearEl.classList.remove("show");
    suggestions = [];
    renderResults();
    qEl.focus();
  });
  document.addEventListener("click", function (e) {
    if (!document.getElementById("search").contains(e.target)) resEl.hidden = true;
  });

  /* ----------------------------------------------------------- metrics */
  function mcard(n, label, cls) {
    return '<div class="metric ' + (cls || "") + '"><b>' + n + "</b><span>" + label + "</span></div>";
  }

  function metricZones() {
    var ol = document.getElementById("metricZones");
    ol.innerHTML = "";
    D.zones.slice(0, 8).forEach(function (z, idx) {
      var li = document.createElement("li");
      li.className = "zone";
      li.dataset.level = z.level;
      li.innerHTML =
        '<div class="zone-top"><span class="rank">' + String(idx + 1).padStart(2, "0") + "</span>" +
        "<h3>" + esc(z.name) + '</h3><span class="score">' + Math.round(z.score) + "</span></div>" +
        '<div class="bar"><i style="width:' + Math.max(4, z.score) + '%"></i></div>' +
        '<div class="zone-meta">' + fmt.format(z.obs) + " sightings · " +
        (z.fatal ? z.fatal + " fatal · " : "") + esc(z.area) + "</div>";
      li.addEventListener("click", function () {
        flyToView([z.lat, z.lon], z.radius_km > 6 ? 10 : 12, { duration: 0.9 });
        setTimeout(function () { openZonePopup(z); }, 950);
      });
      ol.appendChild(li);
    });
  }

  function renderMetrics() {
    var m = D.meta;
    document.getElementById("metricCards").innerHTML =
      mcard(fmt.format(m.obs_total), "sightings 2010–26") +
      mcard(m.incidents, "attacks 2021–26") +
      mcard(m.fatal, "deaths", "danger") +
      mcard(m.major, "serious injuries");

    var years = Object.keys(D.by_year).map(Number).sort(function (a, b) { return a - b; });
    var ymax = Math.max.apply(null, years.map(function (y) { return D.by_year[y]; }));
    var yc = document.getElementById("yearChart");
    yc.innerHTML = "";
    years.forEach(function (y) {
      var v = D.by_year[y] || 0;
      var b = document.createElement("div");
      b.className = "bar";
      b.dataset.year = y;
      b.title = y + ": " + fmt.format(v) + " sightings";
      b.innerHTML = "<em>" + v + '</em><i style="height:' + Math.max(2, (v / ymax) * 100) +
        '%"></i><span>' + (y % 2 === 0 ? String(y).slice(2) : "") + "</span>";
      b.addEventListener("click", function () { setYear(y); showView("explore"); });
      yc.appendChild(b);
    });

    var ay = {};
    D.incidents.filter(function (i) { return i.era === "recent"; }).forEach(function (i) {
      var y = +i.date.slice(0, 4);
      ay[y] = (ay[y] || 0) + 1;
    });
    var amax = Math.max.apply(null, Object.keys(ay).map(function (k) { return ay[k]; }));
    var ac = document.getElementById("attackChart");
    ac.innerHTML = "";
    [2021, 2022, 2023, 2024, 2025, 2026].forEach(function (y) {
      var v = ay[y] || 0;
      var b = document.createElement("div");
      b.className = "bar";
      b.title = y + ": " + v + " attacks";
      b.innerHTML = "<em>" + v + '</em><i style="height:' + Math.max(2, (v / amax) * 100) +
        '%;background:linear-gradient(180deg,#ff8a7a,#7a1f1f)"></i><span>' + y + "</span>";
      ac.appendChild(b);
    });

    var f = m.fatal, mj = m.major, mi = Math.max(0, m.incidents - f - mj);
    var tot = f + mj + mi;
    var a = (f / tot) * 100, b2 = ((f + mj) / tot) * 100;
    document.getElementById("donut").style.background =
      "conic-gradient(#ff4d4d 0 " + a + "%, #ffb648 " + a + "% " + b2 + "%, #ffd60a " + b2 + "% 100%)";
    document.getElementById("donutTotal").innerHTML = tot + "<small>ATTACKS</small>";
    document.getElementById("donutLegend").innerHTML =
      '<li><i style="background:#ff4d4d"></i>fatal<b>' + f + "</b></li>" +
      '<li><i style="background:#ffb648"></i>serious<b>' + mj + "</b></li>" +
      '<li><i style="background:#ffd60a"></i>minor<b>' + mi + "</b></li>";

    var cc = {};
    D.incidents.filter(function (i) { return i.era === "recent"; }).forEach(function (i) {
      cc[i.county] = (cc[i.county] || 0) + 1;
    });
    var ckeys = Object.keys(cc).sort(function (x, y) { return cc[y] - cc[x]; });
    var cmax = cc[ckeys[0]] || 1;
    document.getElementById("countyChart").innerHTML = ckeys.map(function (k) {
      return '<div class="hbar"><span>' + esc(k) + '</span><div class="t"><i style="width:' +
        ((cc[k] / cmax) * 100) + '%"></i></div><b>' + cc[k] + "</b></div>";
    }).join("");

    var mm = new Array(12).fill(0);
    D.incidents.filter(function (i) { return i.era === "recent"; }).forEach(function (i) {
      mm[+i.date.slice(5, 7) - 1]++;
    });
    var mmax = Math.max.apply(null, mm);
    var mc = document.getElementById("monthChart");
    mc.innerHTML = "";
    ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"].forEach(function (lbl, idx) {
      var v = mm[idx];
      var b = document.createElement("div");
      b.className = "bar";
      b.title = v + " attack" + (v === 1 ? "" : "s");
      b.innerHTML = "<em>" + (v || "") + '</em><i style="height:' + Math.max(2, (v / mmax) * 100) +
        '%;background:linear-gradient(180deg,#ffb648,#8a5a1c)"></i><span>' + lbl + "</span>";
      mc.appendChild(b);
    });

    var byType = { sign: 0, advisory: 0, removal: 0, social: 0 };
    D.signals.forEach(function (g) { byType[g.type] = (byType[g.type] || 0) + 1; });
    var srows = [
      ["Official warnings", byType.sign + byType.advisory, "#ffb648"],
      ["Nuisance removals", byType.removal, "#c084fc"],
      ["Public reports", byType.social, "#46e0bd"]
    ];
    var smax = Math.max.apply(null, srows.map(function (r) { return r[1]; }));
    document.getElementById("signalChart").innerHTML = srows.map(function (r) {
      return '<div class="hbar"><span>' + r[0] + '</span><div class="t"><i style="width:' +
        ((r[1] / smax) * 100) + "%;background:linear-gradient(90deg," + r[2] + "66," + r[2] + ')"></i></div><b>' +
        r[1] + "</b></div>";
    }).join("");

    metricZones();
  }



  /* ---------------------------------------------------------- wiring */
  function setLayerVisible(name, on) {
    var ids = name === "heat" ? ["heat"] : name === "zones" ? ["zones-fill", "zones-line"] :
      name === "incidents" ? ["inc"] : name === "signals" ? ["signals"] : ["crocs"];
    ids.forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    });
  }

  document.querySelectorAll("[data-layer]").forEach(function (input) {
    input.addEventListener("change", function () {
      var name = input.dataset.layer;
      setLayerVisible(name, input.checked);
      if (name === "heat") { /* data already loaded */ }
    });
  });

  var currentBase = "dark";
  var imageryEl = document.getElementById("imageryDate");

  function setBase(kind) {
    currentBase = kind;
    ["dark", "sat", "sentinel"].forEach(function (id) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", id === kind ? "visible" : "none");
      }
    });
    document.querySelectorAll(".seg button").forEach(function (x) {
      x.classList.toggle("on", x.dataset.base === kind);
    });
    updateImageryBadge();
  }
  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { setBase(b.dataset.base); });
  });

  var WB_CONFIG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
  var meta = { url: null, loading: false, waiters: [], cache: {} };
  var imageryTimer = null;

  function withMetadata(cb) {
    if (meta.url) return cb(meta.url);
    meta.waiters.push(cb);
    if (meta.loading) return;
    meta.loading = true;
    fetch(WB_CONFIG).then(function (r) { return r.json(); }).then(function (cfg) {
      var best = null;
      Object.keys(cfg).forEach(function (k) {
        var it = cfg[k] || {};
        var m = /Wayback (\d{4}-\d{2}-\d{2})/.exec(it.itemTitle || "");
        if (m && it.metadataLayerUrl && (!best || m[1] > best.date)) {
          best = { date: m[1], url: it.metadataLayerUrl };
        }
      });
      meta.url = best ? best.url : "";
      meta.loading = false;
      meta.waiters.splice(0).forEach(function (f) { if (meta.url) f(meta.url); });
    }).catch(function () { meta.loading = false; meta.waiters = []; });
  }

  function fmtImageryDate(v) {
    if (!v) return "";
    var s = String(v);
    var mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return mo[+s.slice(4, 6) - 1] + " " + s.slice(0, 4);
  }
  function showImagery(html, title) {
    imageryEl.innerHTML = html;
    imageryEl.title = title || "";
    imageryEl.hidden = false;
  }
  function hideImagery() { imageryEl.hidden = true; }

  function updateImageryBadge() {
    if (currentBase === "sentinel") {
      showImagery("Sentinel-2 mosaic <b>2025</b> · 10 m", "Annual cloudless Sentinel-2 mosaic, 10 m per pixel");
      return;
    }
    if (currentBase !== "sat") { hideImagery(); return; }
    showImagery("Imagery date&nbsp;…");
    var c = map.getCenter();
    var key = c.lat.toFixed(2) + "," + c.lng.toFixed(2);
    if (meta.cache[key]) return renderMeta(meta.cache[key]);

    withMetadata(function (base) {
      var q = base.replace(/\/$/, "") + "/4/query?geometry=" + c.lng + "," + c.lat +
        "&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects" +
        "&outFields=SRC_DATE,NICE_NAME,SRC_RES&returnGeometry=false&f=json";
      fetch(q).then(function (r) { return r.json(); }).then(function (d) {
        var f = (d.features || [])[0];
        if (!f) { hideImagery(); return; }
        meta.cache[key] = f.attributes;
        renderMeta(f.attributes);
      }).catch(hideImagery);
    });
  }

  function renderMeta(a) {
    if (!a) { hideImagery(); return; }
    var res = a.SRC_RES ? (a.SRC_RES < 1 ? Math.round(a.SRC_RES * 100) + " cm" : a.SRC_RES.toFixed(1) + " m") : "";
    showImagery(
      "Imagery <b>" + fmtImageryDate(a.SRC_DATE) + "</b>" + (res ? " · " + res : ""),
      a.NICE_NAME || a.NICE_DESC || ""
    );
  }

  map.on("moveend", function () {
    if (currentBase !== "sat") return;
    clearTimeout(imageryTimer);
    imageryTimer = setTimeout(updateImageryBadge, 400);
  });

  document.getElementById("reset").addEventListener("click", function () {
    flyToView(HOME.center, HOME.zoom, { duration: 0.8 });
  });

  /* boot */
  drawHeat();
  drawZones();
  drawIncidents();
  drawCrocs();
  drawSignals();
  renderSignals();
  renderZones();
  renderIncidents();
  renderMetrics();
  updateBadge();
  if (location.hash === "#metrics") showView("metrics");

  window.ATLAS_MAP = map;

})();
