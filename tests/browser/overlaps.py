"""Do any solid things in the lab pass through each other?

    pip install trimesh python-fcl
    python3 tests/browser/overlaps.py http://localhost:4173

Takes the real shapes from the page: the lab as it opens, each practical, everything set out on the wall
bench and on two island benches, and an island after Tidy Bench. Each thing is shrunk by 2.5 mm a side, so
standing on a shelf does not count, and is then tested against every other and against the room itself.
"""
import json
import sys

import numpy as np
import trimesh
from playwright.sync_api import sync_playwright
from trimesh.collision import CollisionManager

ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
GAP = 0.0025
# Shapes as triangles in metres, one entry for each thing that stands on its own.
SHAPES = """()=>{const l=__lab,V=l.camera.position.clone(),out=[];const bottle=new Map([...l.bottles].map(([k,g])=>[g,'bottle '+k]));
 const shown=o=>{for(let p=o;p;p=p.parent)if(!p.visible)return false;return true};
 const geo=m=>{const g=m.geometry,a=g.attributes.position;if(!a||m.isInstancedMesh)return null;const mat=Array.isArray(m.material)?m.material[0]:m.material;
  if(!mat||mat.visible===false||(mat.transparent&&mat.opacity<.03)||/Plane|Circle|Ring|Shape/.test(g.type))return null;
  if(mat.type==='MeshBasicMaterial'&&(mat.transparent||mat.depthWrite===false))return null;
  for(let p=m;p;p=p.parent)if(/^still|shade/.test(p.name))return null;
  const p=[];for(let i=0;i<a.count;i++){V.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld);p.push(V.x,V.y,V.z)}
  const n=Math.min(g.index?g.index.count:a.count,g.drawRange.start+g.drawRange.count),t=[];for(let i=0;i<n-n%3;i++)t.push(g.index?g.index.getX(i):i);return t.length?{p,t}:null};
 const add=(o,name,fixed)=>{const ms=[];o.traverse(m=>{if(m.isMesh&&shown(m)){const g=geo(m);if(g)ms.push(g)}});if(ms.length)out.push({name,fixed,ms})};
 const say=u=>u.unit??u.stockId??u.apparatusId??u.info??u.handTool??u.station??u.analyser??u.tool??u.ppeStation??'';l.scene.updateMatrixWorld(true);
 l.root.children.forEach((c,i)=>{if(shown(c)){const n=bottle.get(c)??say(c.userData);add(c,'bench '+(n||'part '+i),!n)}});
 l.world.group.children.forEach((c,i)=>{if(shown(c)){const n=say(c.userData);if(i<3)c.traverse(m=>{if(m.isMesh)add(m,'room '+m.name,true)});else add(c,'room '+(n||'part '+i),!n)}});
 return JSON.stringify(out)}"""
ALLOWED: set = set()  # (thing, thing) pairs that are meant to overlap; none so far


def overlaps(units):
    """Pairs of things, at least one of them not a fixed part of the room, that share space."""
    boxes, meshes = [], []
    for u in units:
        ms = [(np.array(m["p"]).reshape(-1, 3), np.array(m["t"], int).reshape(-1, 3)) for m in u["ms"]]
        meshes.append(ms)
        boxes.append((np.min([p.min(0) for p, _ in ms], 0), np.max([p.max(0) for p, _ in ms], 0)))
    found = set()
    for i, u in enumerate(units):
        if u["fixed"]:
            continue
        lo, hi = boxes[i]
        c, k = (lo + hi) / 2, np.maximum(0.2, 1 - 2 * GAP / np.maximum(hi - lo, 1e-4))
        me = None
        for j, v in enumerate(units):
            if i == j or (not v["fixed"] and j < i) or np.any(boxes[j][0] > hi - GAP) or np.any(boxes[j][1] < lo + GAP):
                continue
            if me is None:
                me = CollisionManager()
                for n, (p, t) in enumerate(meshes[i]):
                    me.add_object(str(n), trimesh.Trimesh((p - c) * k + c, t, process=False))
            for p, t in meshes[j]:
                if np.any(p.min(0) > hi - GAP) or np.any(p.max(0) < lo + GAP):
                    continue
                if me.in_collision_single(trimesh.Trimesh(p, t, process=False)):
                    found.add((u["name"], v["name"]))
                    break
    return found - ALLOWED


def main():
    url = sys.argv[1]
    bad = 0
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)

        def lab():
            page = b.new_context(viewport=dict(width=900, height=600)).new_page()
            page.goto(url + "/?debug&seed=1")
            page.wait_for_function("window.__lab && window.__edu", timeout=90000)
            page.wait_for_timeout(9000)
            return page

        def check(page, what):
            nonlocal bad
            f = overlaps(json.loads(page.evaluate(SHAPES)))
            bad += len(f)
            print(f"{'FAIL' if f else 'PASS'} {what}" + "".join(f"\n     {x} passes through {y}" for x, y in sorted(f)), flush=True)

        def at_rest(page):
            """Bottles slide along a shelf to make room: judge them once none has moved for 12 frames."""
            page.wait_for_function("""()=>{const l=__lab,c=l.stage.counts,n=c.drawn+c.skipped,k=[...l.bottles].map(([i,g])=>i+g.position.toArray().map(v=>v.toFixed(4))).join();
              const w=window.__rest??={};if(w.k!==k){w.k=k;w.n=n}return n-w.n>=12}""", timeout=120000)

        def fill(page, what):
            page.evaluate("()=>[...__lab.world.apparatus.keys()].forEach(i=>__edu.takeApparatus(i))")
            page.wait_for_timeout(4000)
            check(page, what + ", all apparatus out")
            page.evaluate("()=>[...__lab.world.stockBottles.keys()].forEach(i=>__edu.takeStock(i))")
            page.wait_for_timeout(9000)
            at_rest(page)
            check(page, what + ", and as many bottles as fit")

        page = lab()
        check(page, "the lab as it opens")
        for t in page.evaluate("()=>[...document.querySelectorAll('#task option')].map(o=>o.value).filter(Boolean)"):
            page.evaluate("i=>{const t=document.getElementById('task');t.value=i;t.dispatchEvent(new Event('change',{bubbles:true}))}", t)
            page.wait_for_timeout(2000)
            check(page, f"practical {t}")
        page.context.close()
        page = lab()
        fill(page, "wall bench")
        page.context.close()
        for ws in ("bench-island-1a", "bench-island-3b"):
            page = lab()
            page.evaluate("w=>__lab.goToWorkstation(w)", ws)
            page.wait_for_function("w=>__lab.benches.active===w&&__lab.mode==='bench'", arg=ws, timeout=90000)
            fill(page, ws)
            page.evaluate("()=>__lab.tidy()")
            page.wait_for_timeout(5000)
            check(page, ws + " after Tidy Bench")
            page.context.close()
        b.close()
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
