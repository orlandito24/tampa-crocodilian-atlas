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

  /* ---------------------------------------------------------- OpenLayers */
  var map = new ol.Map({
    target: "map",
    view: new ol.View({
      center: ol.proj.fromLonLat([HOME.center[1], HOME.center[0]]),
      zoom: HOME.zoom,
      minZoom: 8,
      maxZoom: 18
    }),
    controls: [new ol.control.Zoom(), new ol.control.Attribution()],
    layers: []
  });

  function tileLayer(url, attrib, maxZoom) {
    return new ol.layer.Tile({
      source: new ol.source.XYZ({ url: url, attributions: attrib || "", maxZoom: maxZoom || 19 })
    });
  }

  var ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  var dark = tileLayer(ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors", 16);
  var sat = tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}",
    "Imagery &copy; Esri, Maxar, Earthstar Geographics", 19);
  var sentinel = tileLayer("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg",
    "Sentinel-2 cloudless 2025 &copy; EOX (modified Copernicus data)", 17);
  var labels = tileLayer(ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", "", 16);

  sat.setVisible(false);
  sentinel.setVisible(false);
  labels.setZIndex(30);
  map.addLayer(dark);
  map.addLayer(sat);
  map.addLayer(sentinel);
  map.addLayer(labels);

  function rgba(hex, a) {
    var h = hex.replace("#", "");
    var n = parseInt(h.length === 3 ? h.split("").map(function (c) { return c + c; }).join("") : h, 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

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

  var heatSource = new ol.source.Vector();
  var heatLayer = new ol.layer.Heatmap({
    source: heatSource,
    blur: 16,
    radius: 10,
    weight: function (f) { return f.get("w"); },
    gradient: ["#103a50", "#175f74", "#24a795", "#9fd23f", "#ffc247", "#ff7a2f", "#ff2d2d"],
    zIndex: 10
  });
  map.addLayer(heatLayer);

  function drawHeat() {
    var fs = [];
    D.points.forEach(function (p) {
      if (!inFilter(p[2])) return;
      fs.push(new ol.Feature({
        geometry: new ol.geom.Point(ol.proj.fromLonLat([p[1], p[0]])),
        w: p[3] ? 1 : 0.75
      }));
    });
    heatSource.clear();
    heatSource.addFeatures(fs);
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

  /* popup overlay */
  var popEl = document.createElement("div");
  popEl.className = "atlas-popup";
  var popup = new ol.Overlay({
    element: popEl, positioning: "bottom-center", offset: [0, -10], stopEvent: false
  });
  map.addOverlay(popup);

  function showPopup(coord, html) {
    popEl.innerHTML = html;
    popup.setPosition(coord);
  }
  function hidePopup() {
    popup.setPosition(undefined);
    popEl.innerHTML = "";
  }

  map.on("singleclick", function (ev) {
    var f = map.forEachFeatureAtPixel(ev.pixel, function (ft) { return ft; }, { hitTolerance: 4 });
    if (f && f.get("popup")) showPopup(ev.coordinate, f.get("popup"));
    else hidePopup();
  });
  map.on("pointermove", function (ev) {
    if (ev.dragging) return;
    map.getTargetElement().style.cursor =
      map.hasFeatureAtPixel(ev.pixel, { hitTolerance: 4 }) ? "pointer" : "";
  });

  /* zones */
  var zoneSource = new ol.source.Vector();
  var zoneLayer = new ol.layer.Vector({
    source: zoneSource, zIndex: 40,
    style: function (f) { return f.get("st"); },
    updateWhileAnimating: true, updateWhileInteracting: true
  });
  map.addLayer(zoneLayer);

  function drawZones() {
    zoneSource.clear();
    D.zones.forEach(function (z) {
      if (!z.in_map) return;
      var c = LEVEL_COLOR[z.level] || "#46e0bd";
      var feat = new ol.Feature(new ol.geom.Circle(
        ol.proj.fromLonLat([z.lon, z.lat]), z.radius_km * 1000));
      feat.set("st", new ol.style.Style({
        stroke: new ol.style.Stroke({ color: rgba(c, 0.85), width: 1.4, lineDash: [4, 5] }),
        fill: new ol.style.Fill({ color: rgba(c, z.level === "extreme" ? 0.10 : 0.055) })
      }));
      feat.set("popup", zonePopup(z));
      zoneSource.addFeature(feat);
    });
  }

  /* incidents */
  var incSource = new ol.source.Vector();
  var incLayer = new ol.layer.Vector({
    source: incSource, zIndex: 50,
    style: function (f) { return f.get("st"); },
    updateWhileAnimating: true, updateWhileInteracting: true
  });
  map.addLayer(incLayer);

  function drawIncidents() {
    incSource.clear();
    D.incidents.forEach(function (i) {
      var feat = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([i.lon, i.lat])));
      var st;
      if (i.era === "older") {
        st = new ol.style.Style({
          image: new ol.style.Circle({
            radius: 5,
            fill: new ol.style.Fill({ color: "rgba(127,149,163,.15)" }),
            stroke: new ol.style.Stroke({ color: "#7f95a3", width: 1.6 })
          })
        });
      } else {
        st = new ol.style.Style({
          image: new ol.style.Circle({
            radius: i.severity === "fatal" ? 7 : i.severity === "major" ? 6 : 5,
            fill: new ol.style.Fill({ color: SEV_COLOR[i.severity] }),
            stroke: new ol.style.Stroke({ color: "#0a1219", width: 1.5 })
          })
        });
      }
      feat.set("st", st);
      feat.set("popup", incPopup(i));
      incSource.addFeature(feat);
    });
  }

  /* crocodiles */
  var crocSource = new ol.source.Vector();
  var crocLayer = new ol.layer.Vector({
    source: crocSource, zIndex: 55,
    style: function (f) { return f.get("st"); }
  });
  map.addLayer(crocLayer);

  function drawCrocs() {
    crocSource.clear();
    D.crocSites.forEach(function (c) {
      var feat = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([c.lon, c.lat])));
      feat.set("st", new ol.style.Style({
        image: new ol.style.RegularShape({
          points: 4, radius: 7, angle: Math.PI / 4,
          fill: new ol.style.Fill({ color: "#46e0bd" }),
          stroke: new ol.style.Stroke({ color: "#06231f", width: 2 })
        })
      }));
      feat.set("popup",
        '<div class="pop-kicker">American crocodile · approximate</div>' +
        '<h3 class="pop-title">' + esc(c.name) + "</h3>" +
        '<div class="pop-loc">' + esc(c.area) + "</div>" +
        '<div class="pop-body">' + esc(c.note) + "</div>" +
        '<div class="pop-body" style="color:#8ba0ad">Exact coordinates are withheld: iNaturalist obscures locations for this federally threatened species.</div>');
      crocSource.addFeature(feat);
    });
  }

  /* warning signals */
  var signalSource = new ol.source.Vector();
  var signalLayer = new ol.layer.Vector({
    source: signalSource, zIndex: 52,
    style: function (f) { return f.get("st"); }
  });
  map.addLayer(signalLayer);

  function signalStyle(type) {
    var fill, stroke, shape;
    if (type === "sign") {
      fill = "#ffb648"; stroke = "#06110f";
      shape = new ol.style.RegularShape({ points: 4, radius: 6.5, angle: 0,
        fill: new ol.style.Fill({ color: fill }), stroke: new ol.style.Stroke({ color: stroke, width: 2 }) });
    } else if (type === "advisory") {
      fill = "#ff8a3d"; stroke = "#06110f";
      shape = new ol.style.RegularShape({ points: 4, radius: 6.5, angle: Math.PI / 4,
        fill: new ol.style.Fill({ color: fill }), stroke: new ol.style.Stroke({ color: stroke, width: 2 }) });
    } else {
      fill = type === "removal" ? "#c084fc" : "#46e0bd";
      shape = new ol.style.Circle({ radius: type === "removal" ? 5.5 : 4.5,
        fill: new ol.style.Fill({ color: fill }),
        stroke: new ol.style.Stroke({ color: "#06110f", width: 1.6 }) });
    }
    return new ol.style.Style({ image: shape });
  }

  function drawSignals() {
    signalSource.clear();
    D.signals.forEach(function (g) {
      var feat = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([g.lon, g.lat])));
      feat.set("st", signalStyle(g.type));
      feat.set("popup", signalPopup(g));
      signalSource.addFeature(feat);
    });
  }

  function openSignalPopup(g) {
    showPopup(ol.proj.fromLonLat([g.lon, g.lat]), signalPopup(g));
  }
  function openZonePopup(z) {
    showPopup(ol.proj.fromLonLat([z.lon, z.lat]), zonePopup(z));
  }
  function openIncidentPopup(i) {
    showPopup(ol.proj.fromLonLat([i.lon, i.lat]), incPopup(i));
  }

  /* search result marker */
  var placeSource = new ol.source.Vector();
  var placeLayer = new ol.layer.Vector({
    source: placeSource, zIndex: 60,
    style: function (f) { return f.get("st"); }
  });
  map.addLayer(placeLayer);

  function engDropPlace(o) {
    placeSource.clear();
    var feat = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([o.lon, o.lat])));
    feat.set("st", new ol.style.Style({
      image: new ol.style.Circle({
        radius: 7,
        fill: new ol.style.Fill({ color: "#46e0bd" }),
        stroke: new ol.style.Stroke({ color: "#0a1219", width: 2 })
      })
    }));
    placeSource.addFeature(feat);
    showPopup(ol.proj.fromLonLat([o.lon, o.lat]),
      '<div class="pop-kicker">Search result</div><h3 class="pop-title">' + esc(o.title) +
      '</h3><div class="pop-loc">' + esc(o.sub) + "</div>");
    return feat;
  }

  function flyToView(target, zoom, opts) {
    var view = map.getView();
    var dur = (opts && opts.duration ? opts.duration : 1) * 1000;
    if (target && typeof target === "object" && !Array.isArray(target) && "s" in target) {
      var ext = ol.proj.transformExtent([target.w, target.s, target.e, target.n], "EPSG:4326", "EPSG:3857");
      view.fit(ext, { duration: dur, maxZoom: (opts && opts.maxZoom) || 15, padding: [50, 50, 50, 50] });
    } else {
      view.animate({
        center: ol.proj.fromLonLat([target[1], target[0]]),
        zoom: zoom,
        duration: dur
      });
    }
  }

  window.ATLAS_LAYERS = { zones: zoneLayer, incidents: incLayer, crocs: crocLayer, signals: signalLayer };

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
    var l = name === "heat" ? heatLayer : name === "zones" ? zoneLayer :
      name === "incidents" ? incLayer : name === "signals" ? signalLayer : crocLayer;
    if (l) l.setVisible(on);
  }

  document.querySelectorAll("[data-layer]").forEach(function (input) {
    input.addEventListener("change", function () {
      setLayerVisible(input.dataset.layer, input.checked);
    });
  });

  var currentBase = "dark";
  var imageryEl = document.getElementById("imageryDate");

  function setBase(kind) {
    currentBase = kind;
    dark.setVisible(kind === "dark");
    sat.setVisible(kind === "sat");
    sentinel.setVisible(kind === "sentinel");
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
    var c = ol.proj.toLonLat(map.getView().getCenter());
    var lon = c[0], lat = c[1];
    var key = lat.toFixed(2) + "," + lon.toFixed(2);
    if (meta.cache[key]) return renderMeta(meta.cache[key]);

    withMetadata(function (base) {
      var q = base.replace(/\/$/, "") + "/4/query?geometry=" + lon + "," + lat +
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
