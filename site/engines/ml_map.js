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
