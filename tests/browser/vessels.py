"""Stage B3: vessels come from the registry. An eighth vessel is registered while the lab runs, given a
plain test shape (the lab itself has none yet), and used by hand with the real mouse and keyboard.

    python3 tests/browser/vessels.py http://localhost:4173 [test numbers]
"""
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

import gestures as G
import holding as H
from gestures import Fail, Setup, check, need

SEVEN = ["beaker", "flask", "tube0", "tube1", "tube2", "tube3", "tube4"]

# A 100 cm³ jar, drawn with the lab's own beaker glass and liquid, standing on a clear part of the bench.
ADD_JAR = r"""() => {
  const L = __lab, R = __edu.registry;
  R.defineType({ id: 'jar100', name: 'jar', kitId: 'beaker250', capacityMl: 100, neck: 'wide', glassJPerK: 60, shockLimitC: 150, glass: 'borosilicate glass', heat: [], stopper: false, centrifuge: false });
  R.add({ id: 'jar', type: 'jar100' });
  const glass = L.beaker.children.find((m) => m.isMesh), liquid = L.liquid;
  const Mesh = liquid.constructor, G = liquid.geometry.constructor;
  const object = new L.beaker.constructor();
  const body = new Mesh(new G(0.026, 0.026, 0.06, 24), glass.material.clone()); body.position.y = 0.03; object.add(body);
  const inside = { r: () => 0.0245, y0: 0.001, y1: 0.06, mouthR: 0.0245 };
  const mesh = new Mesh(new G(1, 1, 1, 24), liquid.material.clone()); object.add(mesh);
  const at = L.rootOf({ x: -1.0, z: 0.9 }, 0); object.position.copy(at);
  L.addVesselBody('jar', { object, inside, liquid: mesh });
  return R.ids().join();
}"""


class Bench(H.Hands):
    def jar(self):
        ids = self.js(ADD_JAR)
        self.frames(6)
        return ids


def t01_seven_as_before(L):
    check(L.js("__edu.registry.ids().join()") == ",".join(SEVEN), "the bench's vessels changed")
    caps = L.js("__edu.registry.ids('all').map(i=>i+':'+__edu.vessels[i].capacityMl).join()")
    check(caps == "beaker:250,flask:250,tube0:20,tube1:20,tube2:20,tube3:20,tube4:20,volflask:300", caps)
    L.kit("beaker250", "conical", "testtubes")
    names = L.js("__edu.registry.ids().map(i=>__lab.vesselName(i)).join('|')")
    check(names == "Beaker|Conical flask|Test tube 1|Test tube 2|Test tube 3|Test tube 4|Test tube 5", names)
    # Each is tapped with a reagent chosen, and gets its dose.
    for v in SEVEN:
        L.js("v=>{__edu.setActive(v);__edu.select('naoh')}", v)
        L.js("()=>document.activeElement?.blur()")
        before = L.vol(v)
        L.page.keyboard.press("Enter")
        check(L.poll(lambda: L.vol(v) > before, 25), f"{v} took no reagent")
        L.poll(lambda: not L.js("__lab.busy"), 15)
    return caps


def t02_bad_operations_change_nothing(L):
    L.kit("beaker250", "conical", "testtubes")
    L.js("()=>{const b=__edu.bridge;const water=[...__lab.itemInfo.values()].find(i=>i.id==='water');b.addMeasured('beaker',water,100);b.addMeasured('tube0',water,20)}")
    L.frames(20)
    out = L.js("""ids => {
      const b = __edu.bridge, water = [...__lab.itemInfo.values()].find((i) => i.id === 'water');
      const seen = () => JSON.stringify(ids.map((i) => { const { observations, ...v } = __edu.vessels[i]; return v; }));
      const tries = {
        unknown: () => b.add('bucket', water), itself: () => b.pour('beaker', 'beaker', 5), nan: () => b.pour('beaker', 'flask', NaN), minus: () => b.pour('beaker', 'flask', -5),
        full: () => b.addMeasured('tube0', water, 5), empty: () => b.pour('tube1', 'flask', 5), stopper: () => b.seal('beaker'), spin: () => b.centrifuge('flask'),
        heatTube: () => b.setHeat('tube0', 'hotplate', 100), broken: () => b.add('beaker', { name: 'x', dispense: { volumeMl: NaN, adds: {} } }), station: () => b.pour('beaker', 'volflask', 5) };
      return Object.entries(tries).map(([k, f]) => { const a = seen(), r = f(); return [k, r.ok, r.code, a === seen(), r.message]; });
    }""", SEVEN)
    for k, ok, code, same, msg in out:
        check(not ok and same and msg, f"{k}: ok={ok} code={code} unchanged={same} {msg}")
    return ", ".join(f"{k}: {code}" for k, _, code, _, _ in out)


def t03_an_eighth_vessel_by_hand(L):
    L.kit("beaker250")
    check(L.jar().endswith(",jar"), "not registered")
    L.open("naoh")
    L.take("b:naoh")
    q = L.over("jar")
    need((L.reagent() or {}).get("target") == "jar", f"the bottle is not over the jar: {L.reagent()}")
    L.slide(q, 110)
    L.poll(lambda: L.vol("jar") > 15, 20)
    L.up()
    L.frames(20)
    v = L.vol("jar")
    check(v > 15 and L.still(lambda: L.vol("jar")), f"{v} cm³ in the jar")
    L.page.keyboard.press("Escape")
    L.poll(lambda: not L.js("!!__lab.reagent"), 6)
    e = L.log("pour")
    check(len(e) == 1 and abs(e[0]["volumeMl"] - v) < 0.02, f"log {e}")
    na = L.js("__edu.vessels.jar.species['Na+']")
    check(abs(na - v / 1000) < 1e-6, f"{na} mol Na+ in {v} cm³ of 1 M")
    # And from the beaker into it, past the brim: the excess is spilt and recorded.
    L.fill(150)
    L.take("beaker")
    q = L.over("jar")
    need(L.js("__lab.vesselDrag?.target") == "jar", "the beaker is not over the jar")
    L.slide(q, 200)
    check(L.poll(lambda: L.vol("jar") > 99.9 and L.js("__t.lost()") > 1, 40), f"it was not filled past the brim: {L.vol('jar')}, {L.js('__t.lost()')} lost")
    L.up()
    L.frames(20)
    total = L.vol() + L.vol("jar") + L.js("__t.lost()")
    check(L.vol("jar") <= 100 + 1e-6, f"{L.vol('jar')} cm³ in a 100 cm³ jar")
    check(abs(total - 150 - v) < H.ROUND, f"{total} cm³ accounted for, of {150 + v}")
    L.page.screenshot(path="/tmp/jar.png")
    return f"{v:.1f} cm³ poured in from a bottle; then filled to {L.vol('jar'):.1f} from the beaker, {L.js('__t.lost()'):.1f} spilt"


def t04_eighth_vessel_undo_and_reset(L):
    L.kit("beaker250")
    L.jar()
    L.js("()=>{__edu.setActive('jar');__edu.select('hcl')}")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    check(L.poll(lambda: L.vol("jar") > 1, 25), "no dose")
    L.poll(lambda: not L.js("__lab.busy"), 15)
    L.page.keyboard.press("Control+z")
    check(L.poll(lambda: L.vol("jar") == 0, 5), "undo left liquid in the jar")
    L.page.keyboard.press("Enter")
    L.poll(lambda: L.vol("jar") > 1, 25)
    L.poll(lambda: not L.js("__lab.busy"), 15)
    L.js("()=>document.getElementById('reset').click()")
    check(L.poll(lambda: L.vol("jar") == 0, 5) and L.js("__edu.vessels.jar.capacityMl") == 100, "not washed, or came back as another size")
    return "dose, undo, dose, wash"


def t05_undo_while_a_pipette_runs_in(L):
    L.kit("beaker250", "pipette25")
    L.js("()=>{__edu.setActive('beaker');__edu.select('naoh')}")
    L.js("""()=>{const it=[...__lab.itemInfo.values()].find(i=>i.id==='naoh');window.__sent=__edu.instruments.hooks.deliver(it,25,'pipette','25.0 cm3 by pipette')}""")
    need(L.js("window.__sent") is True, "the delivery did not start")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Control+z")
    time.sleep(6)
    check(L.vol() == 0, f"{L.vol()} cm³ appeared after undo")
    return "nothing appears afterwards"


TESTS = [v for k, v in sorted(globals().items()) if k[0] == "t" and k[1:3].isdigit()]


def main():
    fails, errors = 0, []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=G.ARGS)
        for n, fn in enumerate(TESTS, 1):
            if G.ONLY and n not in G.ONLY:
                continue
            t, lab = time.time(), None
            try:
                lab = Bench(browser)
                status, detail = "PASS", fn(lab)
            except (Fail, Setup) as e:
                status, detail = "FAIL", str(e)
            except Exception as e:
                status, detail = "FAIL", "crashed: " + str(e)[:300]
                traceback.print_exc()
            if lab:
                errors += [f"{n:02d}: {e}" for e in lab.errors]
                lab.close()
            fails += status == "FAIL"
            print(f"{status} {n:02d} {fn.__name__[4:]} — {detail} ({time.time() - t:.0f} s)", flush=True)
        browser.close()
    print("page errors:", errors or "none")
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
