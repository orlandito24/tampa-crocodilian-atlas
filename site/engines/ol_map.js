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
