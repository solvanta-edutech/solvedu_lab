"""Stage B6: measurements, not a test. Nothing passes or fails: limits wait for the reference phone.

    python3 tests/browser/profile.py http://localhost:4173

Drawing here is done in software, so frame rates mean nothing and are not reported. What carries over to a real device
is the work the lab's own code does per tick and per frame, how much it asks the graphics chip to draw, what has
to be downloaded, and how the session log grows. "Slowed" uses Chrome's processor throttling, which is only a guide.
"""
import json
import time

from playwright.sync_api import sync_playwright

import holding as H

TICKS = """n=>{const s=__edu.session,a=performance.now();for(let i=0;i<n;i++)s.tick();return (performance.now()-a)/n}"""
DRAW = """()=>{const i=__lab.renderer.info;return{calls:i.render.calls,triangles:i.render.triangles,geometries:i.memory.geometries,textures:i.memory.textures}}"""
LOOP = """n=>new Promise(done=>{const r=__lab.renderer,real=r.render;r.render=()=>{};const g=performance;let k=0,spent=0;const raf=window.requestAnimationFrame;
  window.requestAnimationFrame=f=>raf(t=>{const a=g.now();f(t);spent+=g.now()-a;if(++k===n){window.requestAnimationFrame=raf;r.render=real;done(spent/n)}})})"""


def main():
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=H.G.ARGS)
        for name, touch in (("laptop", False), ("phone-sized", True)):
            L = H.Hands(b, touch)
            size = L.js("()=>performance.getEntriesByType('resource').reduce((a,e)=>{const k=e.name.split('.').pop().split('?')[0];a[k]=(a[k]??0)+e.decodedBodySize;a.all=(a.all??0)+e.decodedBodySize;return a},{})")
            L.kit("beaker250", "conical", "testtubes", "burette", "hotplate", "tripod", "waterbath")
            for i, v in enumerate(["beaker", "flask", "tube0", "tube1"]):
                L.js("([v,i])=>{const it=k=>[...__lab.itemInfo.values()].find(x=>x.id===k);__edu.bridge.addMeasured(v,it(['hcl','naoh','cuso4','hcl01'][i]),12);__edu.bridge.add(v,it(['mg','phth','naoh','na2co3'][i]))}", [v, i])
            cdp = L.ctx.new_cdp_session(L.page)
            r = {"downloaded_kB": {k: round(v / 1024) for k, v in size.items() if v > 50_000}, "drawing": L.js(DRAW)}
            for rate in (1, 4, 6):
                cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
                L.js(TICKS, 200)
                r[f"slowed_{rate}x"] = {"tick_ms": round(L.js(TICKS, 400), 3), "frame_without_drawing_ms": round(L.js(LOOP, 30), 2)}
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
            heap = lambda: (cdp.send("HeapProfiler.collectGarbage"), L.js("performance.memory.usedJSHeapSize"))[1] / 1e6
            h0 = heap()
            # A long lesson: 40 minutes with a drop of alkali every second, which is far more than a learner does.
            took = L.js("""()=>{const s=__edu.session,it=[...__lab.itemInfo.values()].find(x=>x.id==='naoh01'),a=performance.now();
              for(let i=0;i<2400;i++){s.bridge.addMeasured('flask',it,0.05,{quiet:true});for(let k=0;k<20;k++)s.tick()}return performance.now()-a}""")
            r["40_minute_lesson"] = {
                "simulated_in_s": round(took / 1000, 2), "heap_grew_MB": round(heap() - h0, 1),
                "session_record_kB": round(L.js("JSON.stringify(__edu.session.record()).length") / 1024),
                "replayed_in_s": round(L.js("()=>{const a=performance.now();const d=__edu.replayDifferences();if(d.length)throw new Error(d[0]);return performance.now()-a}") / 1000, 2),
            }
            r["page_errors"] = L.errors
            out[name] = r
            L.close()
        b.close()
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
