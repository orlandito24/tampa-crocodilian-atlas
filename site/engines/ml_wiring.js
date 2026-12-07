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
