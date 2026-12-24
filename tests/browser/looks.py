"""The same views of the lab every time, with what each one costs to draw. For comparing before and after.

    python3 tests/browser/looks.py http://localhost:4173 outdir [view ...]

Drawing is in software here, so "draw_ms" only compares two builds on the same machine: it is not a frame rate.
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

SETUP = """()=>{const it=k=>[...__lab.itemInfo.values()].find(x=>x.id===k);
 __edu.bridge.addMeasured('beaker',it('cuso4'),120);__edu.bridge.addMeasured('flask',it('hcl01'),25);__edu.bridge.addMeasured('flask',it('naoh'),4);__edu.bridge.add('flask',it('phth'));
 __edu.bridge.addMeasured('tube0',it('cuso4'),6);__edu.bridge.addMeasured('tube1',it('hcl'),8);}"""
# Camera and target in bench units (0.25 m), as LabScene.toWorld takes them.
VIEWS = {
    "bench": ((0, 2.6, 6.4), (0, 0.72, -0.45)),
    "glass": ((0.35, 0.95, 2.3), (0.1, 0.32, 0.45)),
    "shelf": ((0.4, 1.5, 1.6), (0.1, 1.0, -1.2)),
    "label": ((-1.2, 0.75, 0.6), (-1.2, 0.55, -1.2)),
    "side": ((3.4, 1.7, 3.2), (0, 0.4, 0)),
}
WALKS = {"room": None, "walk": None}
DRAW = """()=>{const l=__lab,r=l.renderer,g=r.getContext(),px=new Uint8Array(4);const go=()=>{r.render(l.scene,l.camera);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,px)};
 go();const a=performance.now();for(let i=0;i<4;i++)go();const ms=(performance.now()-a)/4;const i=r.info;
 return{draw_ms:Math.round(ms),calls:i.render.calls,triangles:i.render.triangles,textures:i.memory.textures,programs:i.programs.length}}"""


def main():
    url, out = sys.argv[1], sys.argv[2]
    only = sys.argv[3:]
    os.makedirs(out, exist_ok=True)
    res = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
        ctx = b.new_context(viewport=dict(width=1280, height=720))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        got = {}
        page.on("response", lambda r: got.__setitem__(r.url.split("?")[0].split("/")[-1], int(r.headers.get("content-length", 0) or 0)))
        page.goto(url + "?debug&seed=1")
        page.wait_for_function("window.__lab && window.__edu", timeout=90000)
        page.wait_for_timeout(8000)
        res["download_kB"] = round(sum(got.values()) / 1024)
        res["largest"] = sorted(((v // 1024, k) for k, v in got.items()), reverse=True)[:6]
        page.evaluate("()=>{__lab.stage?.pin(1);if(__lab.stage)__lab.stage.key.castShadow=true;__lab.setRig({beaker:true,burette:true,flask:true,tile:true});__lab.setTubes(true);__lab.setHeatKit({hotplate:true,tripod:true,bath:false})}")
        page.evaluate(SETUP)
        page.wait_for_timeout(6000)
        page.add_style_tag(content="body>*:not(.app),.app *:not(canvas):not(:has(canvas)){visibility:hidden!important}canvas{visibility:visible!important}")
        for name in [*VIEWS, *WALKS]:
            if only and name not in only:
                continue
            if name in VIEWS:
                page.evaluate("""([c,t])=>{const l=__lab;l.setMode('bench');l.camTween=null;l.controls.minDistance=0.01;l.controls.enableDamping=false;
                  l.camera.position.copy(l.toWorld(...c));l.controls.target.copy(l.toWorld(...t));l.controls.update()}""", VIEWS[name])
            elif name == "room":
                page.evaluate("()=>{__lab.setCameraPreset('room')}")
            else:
                page.evaluate("()=>{__lab.setMode('walk')}")
            page.wait_for_timeout(3500)
            res[name] = page.evaluate(DRAW)
            page.screenshot(path=f"{out}/{name}.png")
        res["page_errors"] = errors
        b.close()
    print(json.dumps(res, indent=1))
    json.dump(res, open(f"{out}/cost.json", "w"), indent=1)


if __name__ == "__main__":
    main()
