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

  /* ---------------------------------------------------------------- map */
  var map = L.map("map", {
    zoomControl: false,
    minZoom: 8,
    maxZoom: 18,
    zoomSnap: 0.5,
    zoomDelta: 0.5,
    preferCanvas: true
  }).setView(HOME.center, HOME.zoom);

  L.control.zoom({ position: "bottomright" }).addTo(map);

  map.on("resize", function () { if (heat && map.hasLayer(heat)) heat._reset(); });

  map.createPane("maplabels");
  map.getPane("maplabels").style.zIndex = 450;

  var dark = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { maxNativeZoom: 16, maxZoom: 19, attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }
  );
  var labels = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    { pane: "maplabels", maxNativeZoom: 16, maxZoom: 19 }
  );
  var light = L.tileLayer(
    "https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    { maxNativeZoom: 19, maxZoom: 19, attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }
  );
  var sat = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }
  );
  var sentinel = L.tileLayer(
    "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg",
    { maxNativeZoom: 17, maxZoom: 18,
      attribution: "Sentinel-2 cloudless 2025 &copy; EOX (modified Copernicus data)" }
  );
  /* basemap is set by setBase() at boot — satellite by default */

  /* Hide the heat canvas for the whole gesture. leaflet.heat can only
     re-project on moveend, and WKWebView/iOS does not always transform the
     canvas during pinch, so keeping it visible makes it look frozen. */
  /* Pans only translate the pane, so the heat can stay live: redraw it while
     the gesture runs. Pinch/wheel zooms animate via a canvas transform that
     WKWebView does not always apply, so those hide and return on zoomend. */
  var zooming = false;
  map.on("zoomstart", function () { if (flying) return; zooming = true; hideHeat(); });
  map.on("zoomend", function () { if (flying) return; zooming = false; showHeat(); });
  map.on("movestart", function () {
    if (flying) return;
    moving = true;
    startHeatFollow();
  });
  map.on("moveend", function () {
    if (flying) return;
    moving = false;
    stopHeatFollow();
    if (!zooming) showHeat();
  });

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

  /* --------------------------------------------------------------- heat */
  var GRADIENT = {
    0.0: "#103a50",
    0.18: "#175f74",
    0.36: "#24a795",
    0.54: "#9fd23f",
    0.72: "#ffc247",
    0.88: "#ff7a2f",
    1.0: "#ff2d2d"
  };

  var year = 0;          // 0 = all, -1 = 2010-2020, else a single year
  var heat = null;

  function inFilter(y) {
    if (year === 0) return true;
    if (year === -1) return y <= 2020;
    return y === year;
  }

  function heatData() {
    var out = [];
    for (var i = 0; i < D.points.length; i++) {
      var p = D.points[i];
      if (!inFilter(p[2])) continue;
      out.push([p[0], p[1], p[3] ? 1.8 : 1]);
    }
    return out;
  }

  function drawHeat() {
    if (heat) { map.removeLayer(heat); heat = null; }
    heat = L.heatLayer(heatData(), {
      radius: 13,
      blur: 14,
      max: 22,
      minOpacity: 0.28,
      maxZoom: 15,
      gradient: GRADIENT
    });
    if (document.querySelector('[data-layer="heat"]').checked) heat.addTo(map);
    if (moving || flying) startHeatFollow();
    updateBadge();
  }

  /* Programmatic flyTo changes zoom without a zoomanim event, so leaflet.heat
     cannot rescale its canvas mid-flight. Fade it out for the duration and
     redraw at the destination instead of showing a frozen overlay. */
  var flyToken = 0, flying = false, moving = false;
  var followTimer = null, heatTicks = 0;
  window.ATLAS_HEAT_TICKS = 0;

  function hideHeat() {
    if (heat && heat._canvas) heat._canvas.classList.add("heat-hidden");
  }
  function showHeat() {
    if (heat && heat._canvas) heat._canvas.classList.remove("heat-hidden");
  }

  /* A reset costs ~10 ms, so during a programmatic flight we re-project the
     heat ~18x/second and let it travel with the map instead of freezing it. */
  function startHeatFollow() {
    if (followTimer) return;
    followTimer = setInterval(function () {
      if (!(flying || moving) || !heat || !heat._reset || !map.hasLayer(heat)) return;
      heat._reset();
      window.ATLAS_HEAT_TICKS = ++heatTicks;
    }, 55);
  }
  function stopHeatFollow() {
    if (followTimer) { clearInterval(followTimer); followTimer = null; }
    if (heat && map.hasLayer(heat) && heat._reset) heat._reset();
  }

  function flyToView(target, zoom, opts) {
    var token = ++flyToken;
    flying = true;
    startHeatFollow();
    var finish = function () {
      if (token !== flyToken) return;
      flying = false;
      stopHeatFollow();
    };
    map.once("moveend", finish);
    setTimeout(finish, (opts && opts.duration ? opts.duration : 1) * 1000 + 1400);
    if (target instanceof L.LatLngBounds) map.flyToBounds(target, opts || {});
    else map.flyTo(target, zoom, opts || {});
  }

  /* ------------------------------------------------------- zones layer */
  var zoneLayer = L.layerGroup().addTo(map);
  var incLayer = L.layerGroup().addTo(map);
  var crocLayer = L.layerGroup().addTo(map);
  var signalLayer = L.layerGroup().addTo(map);
  window.ATLAS_LAYERS = { zones: zoneLayer, incidents: incLayer, crocs: crocLayer, signals: signalLayer };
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
      '<div class="pop-body">' + esc(z.blurb) + "</div>" +
      incHtml
    );
  }

  function drawZones() {
    zoneLayer.clearLayers();
    D.zones.forEach(function (z) {
      if (!z.in_map) return;
      var c = LEVEL_COLOR[z.level] || "#46e0bd";
      L.circle([z.lat, z.lon], {
        radius: z.radius_km * 1000,
        color: c,
        weight: 1.3,
        opacity: 0.85,
        dashArray: "4 5",
        fillColor: c,
        fillOpacity: z.level === "extreme" ? 0.1 : 0.055,
        interactive: true
      })
        .bindPopup(zonePopup(z), { maxWidth: 320 })
        .bindTooltip(z.name + " — risk " + Math.round(z.score) + "/100", { direction: "top" })
        .addTo(zoneLayer);
    });
  }

  /* -------------------------------------------------- incidents layer */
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

  function drawIncidents() {
    incLayer.clearLayers();
    D.incidents.forEach(function (i) {
      var marker;
      if (i.era === "older") {
        marker = L.circleMarker([i.lat, i.lon], {
          radius: 5, color: "#7f95a3", weight: 1.6, fillColor: "#7f95a3", fillOpacity: 0.12
        });
      } else if (i.severity === "fatal") {
        marker = L.marker([i.lat, i.lon], {
          icon: L.divIcon({
            className: "fatal-pin",
            html: "<i></i>",
            iconSize: [15, 15],
            iconAnchor: [7, 7]
          }),
          zIndexOffset: 800,
          riseOnHover: true
        });
      } else {
        marker = L.circleMarker([i.lat, i.lon], {
          radius: i.severity === "major" ? 6 : 5,
          color: "#0a1219",
          weight: 1.5,
          fillColor: SEV_COLOR[i.severity],
          fillOpacity: 0.95
        });
      }
      marker.bindPopup(incPopup(i), { maxWidth: 320 });
      marker.bindTooltip(
        i.severity.toUpperCase() + " · " + niceDate(i.date) + " — " + i.location,
        { direction: "top", offset: [0, -6] }
      );
      marker.addTo(incLayer);
    });
  }

  /* ------------------------------------------------------ croc layer */
  function drawCrocs() {
    crocLayer.clearLayers();
    D.crocSites.forEach(function (c) {
      var m = L.marker([c.lat, c.lon], {
        icon: L.divIcon({ className: "croc-pin", iconSize: [12, 12], iconAnchor: [6, 6] }),
        zIndexOffset: 600
      });
      m.bindPopup(
        '<div class="pop-kicker">American crocodile · approximate</div>' +
        '<h3 class="pop-title">' + c.name + "</h3>" +
        '<div class="pop-loc">' + c.area + "</div>" +
        '<div class="pop-body">' + c.note + "</div>" +
        '<div class="pop-body" style="color:#8ba0ad">Exact coordinates are withheld: iNaturalist obscures locations for this federally threatened species. Treat this as a locality, not a pin.</div>'
      );
      m.addTo(crocLayer);
    });
  }

  /* ------------------------------------------------------ signals layer */
  var SIGNAL_LABEL = {
    sign: "WARNING SIGN",
    advisory: "OFFICIAL ADVISORY",
    removal: "GATOR REMOVED",
    social: "PUBLIC REPORT"
  };

  function signalIcon(t) {
    return L.divIcon({
      className: "signal-pin " + t,
      html: "",
      iconSize: [13, 13],
      iconAnchor: [6, 6]
    });
  }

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

  function drawSignals() {
    signalLayer.clearLayers();
    D.signals.forEach(function (g) {
      L.marker([g.lat, g.lon], {
        icon: signalIcon(g.type),
        zIndexOffset: 500,
        riseOnHover: true
      })
        .bindPopup(signalPopup(g), { maxWidth: 320 })
        .bindTooltip((SIGNAL_LABEL[g.type] || g.type) + " — " + g.place, { direction: "top", offset: [0, -6] })
        .addTo(signalLayer);
    });
  }

  function openSignalPopup(g) {
    var opened = false;
    if (map.hasLayer(signalLayer)) {
      signalLayer.eachLayer(function (l) {
        var ll = l.getLatLng && l.getLatLng();
        if (ll && Math.abs(ll.lat - g.lat) < 1e-6 && Math.abs(ll.lng - g.lon) < 1e-6) {
          l.openPopup();
          opened = true;
        }
      });
    }
    if (!opened) {
      L.popup({ maxWidth: 320 }).setLatLng([g.lat, g.lon]).setContent(signalPopup(g)).openOn(map);
    }
  }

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
        var layer = null;
        zoneLayer.eachLayer(function (l) {
          if (l.getLatLng && Math.abs(l.getLatLng().lat - z.lat) < 1e-6 &&
              Math.abs(l.getLatLng().lng - z.lon) < 1e-6) layer = l;
        });
        if (layer) setTimeout(function () { layer.openPopup(); }, 950);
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
          setTimeout(function () {
            incLayer.eachLayer(function (l) {
              var ll = l.getLatLng();
              if (Math.abs(ll.lat - i.lat) < 1e-6 && Math.abs(ll.lng - i.lon) < 1e-6) l.openPopup();
            });
          }, 950);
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

  /* ------------------------------------------------------------ theme */
  var THEME_KEY = "atlas-theme";
  var theme = document.documentElement.dataset.theme || "dark";
  function applyTheme(t, persist) {
    theme = t;
    document.documentElement.dataset.theme = t;
    if (persist) { try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* private mode */ } }
    if (currentBase === "map") setBase("map");
  }
  var themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      applyTheme(theme === "dark" ? "light" : "dark", true);
    });
  }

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

  function openZonePopup(z) {
    var opened = false;
    if (map.hasLayer(zoneLayer)) {
      zoneLayer.eachLayer(function (l) {
        var ll = l.getLatLng && l.getLatLng();
        if (ll && Math.abs(ll.lat - z.lat) < 1e-6 && Math.abs(ll.lng - z.lon) < 1e-6) {
          l.openPopup();
          opened = true;
        }
      });
    }
    if (!opened) {
      L.popup({ maxWidth: 320 }).setLatLng([z.lat, z.lon]).setContent(zonePopup(z)).openOn(map);
    }
  }
  function openIncidentPopup(i) {
    var opened = false;
    if (map.hasLayer(incLayer)) {
      incLayer.eachLayer(function (l) {
        var ll = l.getLatLng();
        if (Math.abs(ll.lat - i.lat) < 1e-6 && Math.abs(ll.lng - i.lon) < 1e-6) {
          l.openPopup();
          opened = true;
        }
      });
    }
    if (!opened) {
      L.popup({ maxWidth: 320 }).setLatLng([i.lat, i.lon]).setContent(incPopup(i)).openOn(map);
    }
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
        var b = L.latLngBounds([[o.extent[3], o.extent[0]], [o.extent[1], o.extent[2]]]);
        flyToView(b, null, { padding: [50, 50], maxZoom: 15, duration: 1.0 });
      } else {
        flyToView([o.lat, o.lon], ZOOM_BY_TYPE[o.type] || 13, { duration: 1.0 });
      }
      if (placeMarker) map.removeLayer(placeMarker);
      placeMarker = L.circleMarker([o.lat, o.lon], {
        radius: 7, color: "#0a1219", weight: 2, fillColor: "#46e0bd", fillOpacity: 1
      }).addTo(map);
      placeMarker.bindPopup(
        '<div class="pop-kicker">Search result</div><h3 class="pop-title">' + esc(o.title) +
        '</h3><div class="pop-loc">' + esc(o.sub) + "</div>"
      ).openPopup();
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



  /* ---------------------------------------------------------- toggles */
  document.querySelectorAll("[data-layer]").forEach(function (input) {
    input.addEventListener("change", function () {
      var name = input.dataset.layer;
      var target = name === "heat" ? heat : name === "zones" ? zoneLayer :
        name === "incidents" ? incLayer : name === "signals" ? signalLayer : crocLayer;
      if (!target) return;
      if (input.checked) target.addTo(map); else map.removeLayer(target);
      if (name === "heat" && input.checked && heat) heat.addTo(map);
      if (name === "croc") drawCrocs();
    });
  });

  /* --------------------------------------------------------- basemap */
  var currentBase = "sat";
  var imageryEl = document.getElementById("imageryDate");

  function setBase(kind) {
    [dark, light, sat, sentinel, labels].forEach(function (l) {
      if (map.hasLayer(l)) map.removeLayer(l);
    });
    currentBase = kind;
    if (kind === "sat") {
      sat.addTo(map);
      labels.addTo(map);
    } else if (kind === "sentinel") {
      sentinel.addTo(map);
      labels.addTo(map);
    } else if (theme === "light") {
      light.addTo(map);
    } else {
      dark.addTo(map);
      labels.addTo(map);
    }
    document.querySelectorAll(".seg button").forEach(function (x) {
      x.classList.toggle("on", x.dataset.base === kind);
    });
    updateImageryBadge();
  }

  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { setBase(b.dataset.base); });
  });

  /* ---- imagery age: read Esri's per-release metadata for the current view -- */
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
    }).catch(function () {
      meta.loading = false;
      meta.waiters = [];
    });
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

  /* ------------------------------------------------------------ boot */
  setBase("sat");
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

  window.ATLAS_MAP = map; // handy for debugging / screenshots
})();
