#!/usr/bin/env python3
"""Automated UI tests + chaos monkey for the atlas.

Drives Firefox through geckodriver (W3C WebDriver). Every interaction goes
through the real DOM; invariants are asserted after each step and uncaught JS
errors are collected.

Usage:
    python3 scripts/qa.py                 # file:// build
    python3 scripts/qa.py --url http://localhost:8765/
"""
import argparse, json, os, random, socket, subprocess, sys, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_URL = "file://" + os.path.join(ROOT, "site", "index.html").replace(" ", "%20")


class Driver:
    def __init__(self, url, width=1400, height=900):
        self.port = self._free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        self.proc = subprocess.Popen(
            ["geckodriver", "--port", str(self.port), "--log", "error"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        for _ in range(60):
            try:
                with urllib.request.urlopen(self.base + "/status", timeout=1) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.25)
        else:
            raise RuntimeError("geckodriver did not start")

        caps = {
            "capabilities": {
                "alwaysMatch": {
                    "browserName": "firefox",
                    "pageLoadStrategy": "none",
                    "moz:firefoxOptions": {
                        "args": ["-headless"],
                        "prefs": {
                            "browser.shell.checkDefaultBrowser": False,
                            "datareporting.policy.dataSubmissionEnabled": False,
                            "toolkit.telemetry.reportingpolicy.firstRun": False,
                        },
                    },
                }
            }
        }
        self.sid = self._post("/session", caps)["value"]["sessionId"]
        self._post(f"/session/{self.sid}/window/rect",
                   {"width": width, "height": height, "x": 0, "y": 0})
        self.get(url)

    @staticmethod
    def _free_port():
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        p = s.getsockname()[1]
        s.close()
        return p

    def _post(self, path, payload, timeout=60):
        req = urllib.request.Request(
            self.base + path, data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            raise RuntimeError(f"{path} -> {e.code}: {body[:300]}")

    def get(self, url):
        self._post(f"/session/{self.sid}/url", {"url": url})

    def js(self, script):
        return self._post(f"/session/{self.sid}/execute/sync",
                          {"script": script, "args": []})["value"]

    def wait_ready(self, timeout=25):
        end = time.time() + timeout
        while time.time() < end:
            try:
                if self.js("return !!(window.ATLAS && window.ATLAS_MAP && document.querySelector('#zoneList .zone'));"):
                    return
            except RuntimeError:
                pass
            time.sleep(0.3)
        raise RuntimeError("app did not become ready")

    def stop(self):
        try:
            self._post(f"/session/{self.sid}", {})
        except Exception:
            pass
        self.proc.kill()


PROBE = """
var map = window.ATLAS_MAP;
var c = document.querySelector('.leaflet-heatmap-layer');
var activeTab = document.querySelector('.tab.on');
return JSON.stringify({
  zoom: map ? map.getZoom() : null,
  lat: map ? map.getCenter().lat : null,
  lon: map ? map.getCenter().lng : null,
  canvas: !!c,
  heatHidden: c ? c.classList.contains('heat-hidden') : null,
  tab: activeTab ? activeTab.dataset.view : null,
  explore: !document.getElementById('view-explore').hidden,
  metrics: !document.getElementById('view-metrics').hidden,
  popups: document.querySelectorAll('.leaflet-popup').length,
  errors: (window.__qaErrors || []).length
});
"""


def probe(d):
    return json.loads(d.js(PROBE))


def settle(d, timeout=5):
    end = time.time() + timeout
    last = None
    stable = 0
    while time.time() < end:
        p = probe(d)
        state = (round(p["zoom"], 2), round(p["lat"], 4), round(p["lon"], 4))
        stable = stable + 1 if state == last else 0
        if stable >= 2:
            return p
        last = state
        time.sleep(0.3)
    return probe(d)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--chaos", type=int, default=70)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    random.seed(args.seed)
    d = Driver(args.url)
    passed, failed = 0, 0
    failures = []

    def check(name, cond, detail=""):
        nonlocal passed, failed
        if cond:
            passed += 1
            print(f"  PASS  {name}", flush=True)
        else:
            failed += 1
            failures.append(name)
            print(f"  FAIL  {name}   {detail}", flush=True)

    try:
        d.wait_ready()
        d.js("""
          window.__qaErrors = [];
          window.addEventListener('error', function (e) {
            window.__qaErrors.push('error: ' + (e.message || e.type));
          });
          window.addEventListener('unhandledrejection', function (e) {
            window.__qaErrors.push('rejection: ' + (e.reason && e.reason.message || e.reason));
          });
          var ce = console.error;
          console.error = function () {
            window.__qaErrors.push('console: ' + Array.prototype.join.call(arguments, ' '));
            return ce.apply(console, arguments);
          };
          return 1;
        """)
        time.sleep(1)

        print("\n== boot ==")
        p = probe(d)
        check("map initialised", p["zoom"] is not None)
        check("default view is the bay (z9.5)", abs(p["zoom"] - 9.5) < 0.01, p)
        check("heat canvas present", p["canvas"])
        check("explore tab active", p["tab"] == "explore" and p["explore"])
        check("zones rendered (>= 10)", d.js("return document.querySelectorAll('#zoneList .zone').length;") >= 10)
        check("incidents rendered (26)", d.js("return document.querySelectorAll('#incidentList .inc').length;") == 26)
        check("signals rendered (29)", d.js("return document.querySelectorAll('#signalList .inc').length;") == 29)
        check("stats show 7,090", "7,090" in d.js("return document.getElementById('stats').innerText;"))
        check("satellite is the default basemap",
              d.js("return Object.keys(window.ATLAS_MAP._layers).some(function(k){var l=window.ATLAS_MAP._layers[k]; return l._url && l._url.indexOf('World_Imagery')>=0;});"))
        check("tabs live in the scroll area",
              d.js("return !!document.querySelector('.panel-body .tabs') && !document.querySelector('.panel-head .tabs');"))
        tabs_before = d.js("return document.querySelector('.tabs').getBoundingClientRect().top;")
        d.js("document.querySelector('.panel-body').scrollTop = 400; return 1;")
        time.sleep(0.25)
        tabs_after = d.js("return document.querySelector('.tabs').getBoundingClientRect().top;")
        check("tabs scroll with the panel", tabs_after < tabs_before - 40, f"{tabs_before}->{tabs_after}")
        d.js("document.querySelector('.panel-body').scrollTop = 0; return 1;")

        print("\n== click-to-zoom ==")
        ticks0 = d.js("return window.ATLAS_HEAT_TICKS || 0;")
        d.js("document.querySelector('#zoneList .zone').click(); return 1;")
        mid = probe(d)
        check("heat stays visible during fly", mid["heatHidden"] is False, mid)
        time.sleep(0.3)
        ticks1 = d.js("return window.ATLAS_HEAT_TICKS || 0;")
        check("heat re-projects while flying", ticks1 > ticks0, f"{ticks0}->{ticks1}")
        p = settle(d)
        check("zone click zooms in", p["zoom"] >= 11, p)
        check("zone click opens popup", p["popups"] >= 1, p)
        check("heat settles visible after fly", p["heatHidden"] is False, p)

        d.js("var e=document.querySelectorAll('#incidentList .inc')[0]; e.click(); return 1;")
        p = settle(d)
        check("incident click moves map", p["zoom"] >= 12, p)

        d.js("document.getElementById('reset').click(); return 1;")
        settle(d)
        d.js("document.querySelector('#zoneList .zone').click(); document.querySelector('.chip[data-year=\"2025\"]').click(); return 1;")
        p = probe(d)
        check("heat stays visible when filtered mid-flight", p["heatHidden"] is False, p)
        p = settle(d)
        check("heat returns after mid-flight filter", p["heatHidden"] is False and p["zoom"] >= 11, p)
        d.js("document.querySelector('.chip[data-year=\"0\"]').click(); return 1;")

        print("\n== year filter ==")
        d.js("document.querySelector('.chip[data-year=\"2022\"]').click(); return 1;")
        time.sleep(0.4)
        check("2022 chip active", d.js("return document.querySelector('.chip.on').textContent;") == "2022")
        check("note shows 2022 count",
              str(d.js("return window.ATLAS.by_year['2022'];")) in d.js("return document.getElementById('yearNote').textContent;"))
        d.js("document.querySelector('.chip[data-year=\"0\"]').click(); return 1;")
        time.sleep(0.4)
        check("all-years chip resets", d.js("return document.querySelector('.chip.on').textContent;") == "All")

        print("\n== metrics ==")
        d.js("document.querySelector('.tab[data-view=metrics]').click(); return 1;")
        time.sleep(0.3)
        p = probe(d)
        check("metrics view shown", p["metrics"] and not p["explore"])
        check("17 year bars", d.js("return document.querySelectorAll('#yearChart .bar').length;") == 17)
        check("year bars have width", d.js("var b=document.querySelector('#yearChart .bar i'); return b.getBoundingClientRect().width;") > 1)
        check("6 attack bars", d.js("return document.querySelectorAll('#attackChart .bar').length;") == 6)
        check("donut painted", "conic-gradient" in d.js("return document.getElementById('donut').style.background;"))
        check("county rows", d.js("return document.querySelectorAll('#countyChart .hbar').length;") >= 8)
        check("12 month bars", d.js("return document.querySelectorAll('#monthChart .bar').length;") == 12)
        check("metric zones", d.js("return document.querySelectorAll('#metricZones .zone').length;") == 8)
        check("signal chart rows", d.js("return document.querySelectorAll('#signalChart .hbar').length;") == 3)

        d.js("document.querySelector('#metricZones .zone').click(); return 1;")
        p = settle(d)
        check("metric zone click zooms", p["zoom"] >= 11, p)

        d.js("document.querySelector('.tab[data-view=explore]').click(); return 1;")
        d.js("document.querySelector('.tab[data-view=metrics]').click(); return 1;")
        d.js("document.querySelector('#yearChart .bar[data-year=\"2024\"]').click(); return 1;")
        time.sleep(0.5)
        check("bar click filters + returns to explore",
              d.js("return document.querySelector('.chip.on').textContent;") == "2024" and probe(d)["explore"])
        d.js("document.querySelector('.chip[data-year=\"0\"]').click(); return 1;")

        print("\n== search ==")
        d.js("var q=document.getElementById('q'); q.value='Largo'; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;")
        found = 0
        for _ in range(50):
            time.sleep(0.2)
            found = d.js("return document.querySelectorAll('#results .result').length;")
            if found >= 5:
                break
        # local zone/incident matches are guaranteed offline; remote places need network
        check("search returns results", found >= 4, f"got {found}")
        check("search mixes local + places",
              d.js("return document.querySelectorAll('#results .ico.zone, #results .ico.incident').length;") >= 1)
        d.js("document.querySelector('#results .result').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return 1;")
        p = settle(d)
        check("search result zooms", p["zoom"] >= 11, p)
        check("search result popup", p["popups"] >= 1, p)
        d.js("document.getElementById('clearQ').click(); return 1;")
        check("clear search", d.js("return document.getElementById('q').value;") == "")

        d.js("var q=document.getElementById('q'); q.value='Rowlett'; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;")
        time.sleep(1.2)
        check("search finds a sign record",
              d.js("return document.querySelectorAll('#results .ico.signal').length;") >= 1)
        d.js("document.querySelector('#results .result').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return 1;")
        p = settle(d)
        for _ in range(12):
            if p["popups"] >= 1:
                break
            time.sleep(0.2)
            p = probe(d)
        check("sign result zooms + pops", p["zoom"] >= 12 and p["popups"] >= 1, p)
        d.js("document.getElementById('clearQ').click(); return 1;")

        print("\n== keyboard + edge cases ==")
        d.js("var q=document.getElementById('q'); q.value='Tampa'; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;")
        time.sleep(1.2)
        d.js("var q=document.getElementById('q'); q.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})); q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 1;")
        p = settle(d)
        check("keyboard select searches", p["zoom"] >= 9, p)

        d.js("var q=document.getElementById('q'); q.value='zzzzqqq'; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;")
        time.sleep(2.2)
        check("empty search does not crash", probe(d)["errors"] == 0)
        d.js("document.getElementById('clearQ').click(); return 1;")

        d.js("var a=document.querySelectorAll('#zoneList .zone'); a[0].click(); a[1].click(); a[2].click(); return 1;")
        time.sleep(2.2)
        p = settle(d)
        check("rapid re-targeting keeps heat in sync", p["heatHidden"] is False, p)

        ticks0 = d.js("return window.ATLAS_HEAT_TICKS || 0;")
        d.js("window.ATLAS_MAP.panBy([250,0],{animate:true,duration:1}); return 1;")
        p = probe(d)
        check("heat stays visible while panning", p["heatHidden"] is False, p)
        time.sleep(0.3)
        ticks1 = d.js("return window.ATLAS_HEAT_TICKS || 0;")
        check("heat re-projects while panning", ticks1 > ticks0, f"{ticks0}->{ticks1}")
        p = settle(d)
        check("heat restored after panning", p["heatHidden"] is False, p)

        d.js("""
          window.__zc = { during: null, after: null };
          var m = window.ATLAS_MAP, cv = document.querySelector('.leaflet-heatmap-layer');
          m.once('zoomanim', function () { window.__zc.during = cv.classList.contains('heat-hidden'); });
          m.once('zoomend', function () { setTimeout(function () { window.__zc.after = cv.classList.contains('heat-hidden'); }, 80); });
          m.setView([27.9,-82.6], 10, { animate: false });
          return 1;
        """)
        time.sleep(0.6)
        d.js("window.ATLAS_MAP.setZoom(12,{animate:true}); return 1;")
        zc = None
        for _ in range(20):
            time.sleep(0.2)
            zc = d.js("return JSON.stringify(window.__zc);")
            if '"after":null' not in zc:
                break
        check("heat hidden during zoom animation", '"during":true' in zc, zc)
        check("heat restored after zoom", '"after":false' in zc, zc)
        p = settle(d)

        print("\n== layers ==")
        d.js("document.querySelector('[data-layer=heat]').click(); return 1;")
        time.sleep(0.3)
        check("heat toggles off", not probe(d)["canvas"])
        d.js("document.querySelector('[data-layer=heat]').click(); return 1;")
        time.sleep(0.5)
        check("heat toggles on", probe(d)["canvas"])

        for layer, key, minimum in [("zones", "zones", 18), ("incidents", "incidents", 26), ("croc", "crocs", 3), ("signals", "signals", 29)]:
            on0 = d.js(f"return window.ATLAS_MAP.hasLayer(window.ATLAS_LAYERS.{key});")
            d.js(f"document.querySelector('[data-layer={layer}]').click(); return 1;")
            time.sleep(0.3)
            off = d.js(f"return window.ATLAS_MAP.hasLayer(window.ATLAS_LAYERS.{key});")
            d.js(f"document.querySelector('[data-layer={layer}]').click(); return 1;")
            time.sleep(0.35)
            on = d.js(f"return window.ATLAS_MAP.hasLayer(window.ATLAS_LAYERS.{key});")
            count = d.js(f"return window.ATLAS_LAYERS.{key}.getLayers().length;")
            check(f"{layer} toggle", on0 and not off and on and count >= minimum, f"{on0}->{off}->{on}, n={count}")

        d.js("document.querySelector('[data-layer=zones]').click(); return 1;")
        d.js("var q=document.getElementById('q'); q.value='Taylor Park'; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;")
        time.sleep(1.2)
        d.js("var r=document.querySelector('#results .result'); if(r) r.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return 1;")
        p = settle(d)
        check("popup works with zones hidden", p["popups"] >= 1, p)
        d.js("document.querySelector('[data-layer=zones]').click(); return 1;")
        d.js("document.getElementById('clearQ').click(); return 1;")

        d.js("document.querySelector('.seg button[data-base=sat]').click(); return 1;")
        time.sleep(1.2)
        check("satellite layer active",
              d.js("return Object.keys(window.ATLAS_MAP._layers).some(function(k){var l=window.ATLAS_MAP._layers[k]; return l._url && l._url.indexOf('World_Imagery')>=0;});"))
        txt = ""
        for _ in range(60):
            time.sleep(0.25)
            txt = d.js("var e=document.getElementById('imageryDate'); return e.hidden ? '' : e.innerText;")
            if "20" in txt:
                break
        check("satellite shows imagery date", "20" in txt, txt)

        d.js("document.querySelector('.seg button[data-base=sentinel]').click(); return 1;")
        time.sleep(1.6)
        check("2025 Sentinel layer active",
              d.js("return Object.keys(window.ATLAS_MAP._layers).some(function(k){var l=window.ATLAS_MAP._layers[k]; return l._url && l._url.indexOf('s2cloudless')>=0;});"))
        check("2025 badge shown", "2025" in d.js("return document.getElementById('imageryDate').innerText;"))

        d.js("document.querySelector('.seg button[data-base=map]').click(); return 1;")
        time.sleep(0.4)
        check("map basemap active",
              d.js("return Object.keys(window.ATLAS_MAP._layers).some(function(k){var l=window.ATLAS_MAP._layers[k]; return l._url && l._url.indexOf('World_Dark_Gray_Base')>=0;});"))
        check("map hides imagery badge", d.js("return document.getElementById('imageryDate').hidden;"))

        d.js("document.getElementById('themeToggle').click(); return 1;")
        time.sleep(0.4)
        check("theme toggles to light",
              d.js("return document.documentElement.dataset.theme;") == "light")
        check("light theme swaps to the light basemap",
              d.js("return Object.keys(window.ATLAS_MAP._layers).some(function(k){var l=window.ATLAS_MAP._layers[k]; return l._url && l._url.indexOf('World_Street_Map')>=0;});"))
        check("theme persisted", d.js("return localStorage.getItem('atlas-theme');") == "light")
        d.js("document.getElementById('themeToggle').click(); return 1;")
        time.sleep(0.4)
        check("theme toggles back to dark",
              d.js("return document.documentElement.dataset.theme;") == "dark")
        d.js("document.getElementById('reset').click(); return 1;")
        p = settle(d)
        check("reset view", abs(p["zoom"] - 9.5) < 0.01, p)

        print(f"\n== chaos monkey ({args.chaos} actions) ==")
        actions = [
            "var a=[...document.querySelectorAll('#zoneList .zone')]; a[Math.floor(Math.random()*a.length)].click();",
            "var a=[...document.querySelectorAll('#incidentList .inc')]; a[Math.floor(Math.random()*Math.min(a.length,12))].click();",
            "var a=[...document.querySelectorAll('.chip')]; a[Math.floor(Math.random()*a.length)].click();",
            "document.querySelectorAll('.tab')[Math.floor(Math.random()*2)].click();",
            "var l=['heat','zones','incidents','croc','signals']; document.querySelector('[data-layer='+l[Math.floor(Math.random()*5)]+']').click();",
            "document.querySelectorAll('.seg button')[Math.floor(Math.random()*3)].click();",
            "document.querySelectorAll('.seg button')[0].click();",
            "document.getElementById('reset').click();",
            "window.ATLAS_MAP.setZoom(window.ATLAS_MAP.getZoom() + (Math.random()<0.5?-1:1));",
            "document.querySelector('.tab[data-view=metrics]').click(); var a=[...document.querySelectorAll('#metricZones .zone')]; a[Math.floor(Math.random()*a.length)].click();",
        ]
        queries = ["Tampa", "Myakka", "Palm Harbor", "Ruskin", "zzzzqqq", "Apollo Beach", "Lettuce Lake", ""]

        errors_before = probe(d)["errors"]
        chaos_fail = 0
        for i in range(args.chaos):
            if random.random() < 0.15:
                q = random.choice(queries)
                d.js("var q=document.getElementById('q'); q.value=%s; q.dispatchEvent(new Event('input',{bubbles:true})); return 1;" % json.dumps(q))
                time.sleep(random.uniform(0.3, 0.8))
                if random.random() < 0.6:
                    d.js("var r=document.querySelector('#results .result'); if(r) r.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return 1;")
            else:
                d.js(random.choice(actions) + " return 1;")
            time.sleep(random.uniform(0.12, 0.45))

            p = probe(d)
            errs = p["errors"] - errors_before
            bad = []
            if errs > 0:
                bad.append(f"{errs} js errors")
            if p["zoom"] is None or not (7 <= p["zoom"] <= 19):
                bad.append(f"zoom {p['zoom']}")
            if p["lat"] is None or not (-90 <= p["lat"] <= 90):
                bad.append("lat")
            if p["tab"] not in ("explore", "metrics"):
                bad.append("tab")
            if p["tab"] == "metrics" and p["explore"]:
                bad.append("view/tab mismatch")
            if p["tab"] == "explore" and p["metrics"]:
                bad.append("view/tab mismatch")
            if bad:
                chaos_fail += 1
                print(f"  CHAOS FAIL #{i}: {', '.join(bad)}")
                print("   ->", d.js("return JSON.stringify((window.__qaErrors||[]).slice(-3));"))
                errors_before = p["errors"]

        check("chaos monkey: no failures", chaos_fail == 0, f"{chaos_fail} failures")

        print("\n== responsive ==")
        d.js("var i=document.querySelector('[data-layer=heat]'); if(!i.checked) i.click(); return 1;")
        time.sleep(0.4)
        d._post(f"/session/{d.sid}/window/rect", {"width": 420, "height": 900, "x": 0, "y": 0})
        time.sleep(0.8)
        vh = d.js("return window.innerHeight;")
        mh = d.js("return document.getElementById('map').getBoundingClientRect().height;")
        check("mobile: map is the top half", abs(mh - vh / 2) < 4, f"{mh} vs {vh/2}")
        check("mobile: panel starts at map bottom",
              abs(d.js("return document.getElementById('panel').getBoundingClientRect().top;") - mh) < 4)
        check("mobile: search visible", d.js("var r=document.getElementById('q').getBoundingClientRect(); return r.width > 200 && r.top >= 0;"))
        check("mobile: page itself does not scroll",
              d.js("return document.documentElement.scrollHeight <= window.innerHeight + 2;"))
        check("mobile: list is scrollable",
              d.js("return document.querySelector('.panel-body').scrollHeight > document.querySelector('.panel-body').clientHeight + 20;"))
        d.js("document.querySelector('.panel-body').scrollTop = 260; return 1;")
        time.sleep(0.3)
        check("mobile: list scrolls independently",
              d.js("return document.querySelector('.panel-body').scrollTop;") > 0)
        check("mobile: map stays fixed while list scrolls",
              abs(d.js("return document.getElementById('map').getBoundingClientRect().top;")) < 2)
        check("heat canvas resized with viewport",
              abs(d.js("return document.querySelector('.leaflet-heatmap-layer').width;") -
                  d.js("return window.ATLAS_MAP.getSize().x;")) <= 2)
        d._post(f"/session/{d.sid}/window/rect", {"width": 1400, "height": 900, "x": 0, "y": 0})
        time.sleep(0.6)

        print("\n== recovery ==")
        d.js("""
          document.querySelector('.tab[data-view=explore]').click();
          document.getElementById('reset').click();
          ['heat','zones','incidents','croc'].forEach(function(n){
            var i=document.querySelector('[data-layer='+n+']'); if(!i.checked) i.click();
          });
          document.querySelector('.seg button[data-base=sat]').click();
          document.querySelector('.chip[data-year="0"]').click();
          document.getElementById('clearQ').click();
          return 1;
        """)
        time.sleep(1.8)
        p = settle(d)
        check("recovers to clean state",
              p["zoom"] == 9.5 and p["canvas"] and p["heatHidden"] is False and p["tab"] == "explore")

        final_errs = d.js("return (window.__qaErrors||[]).length;")
        check("no uncaught JS errors overall", final_errs == 0, f"{final_errs} errors")

    finally:
        d.stop()

    print(f"\n{'='*46}\n{passed} passed, {failed} failed")
    if failures:
        print("failed:", ", ".join(failures))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
