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
