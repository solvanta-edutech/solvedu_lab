"""Stage B4: Undo brings back the whole bench, and liquid is accounted for. Real lab, real buttons.

    python3 tests/browser/undo.py http://localhost:4173 [test numbers]
"""
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

import gestures as G
import holding as H
from gestures import Fail, Setup, check, need

STATE = """()=>{const E=__edu,I=E.instruments,b=I.set.burette;return JSON.stringify({
  ml:Object.fromEntries(E.registry.ids('all').map(i=>[i,+E.vessels[i].volumeMl.toFixed(6)])),
  na:+(E.vessels.flask.species['Na+']??0).toFixed(9), item:b.itemId, scale:+b.scale.toFixed(6), rows:I.rowsData, open:I.pendingInitialReading })}"""


class Bench(H.Hands):
    def state(self):
        return self.js(STATE)

    def undo(self):
        self.js("()=>document.getElementById('undo').click()")
        self.frames(4)

    def scale(self):
        return self.js("__edu.instruments.set.burette.scale")

    def rig(self, item="naoh01"):
        self.kit("burette", "conical", "beaker250", "pipette25")
        self.js("i=>__edu.instruments.fillWith([...__lab.itemInfo.values()].find(x=>x.id===i))", item)
        self.js("()=>__edu.setActive('flask')")
        self.frames(3)

    def tap(self, down):
        self.js("d=>__lab.benchHold({kind:'buretteTap'},d)", down)

    def read(self):
        """Record the burette reading, as typed at eye level."""
        return self.js("()=>{const I=__edu.instruments;I.hooks.eyeLevel=()=>true;return I.recordReading(I.set.burette.correctReading().toFixed(2))}")


def t01_a_run_of_the_burette_is_one_step(L):
    L.rig()
    a = L.state()
    L.tap(True)
    need(L.poll(lambda: L.vol("flask") > 3, 25), "the burette did not run")
    L.tap(False)
    L.frames(5)
    ml, scale = L.vol("flask"), L.scale()
    L.undo()
    check(L.state() == a, f"undo left {L.state()}, was {a}")
    return f"{ml:.2f} cm³ and scale {scale:.2f} both went back in one step"


def t02_drops_one_by_one(L):
    L.rig()
    seen = [L.state()]
    for _ in range(3):
        L.js("()=>__edu.instruments.tapDrop()")
        n = L.vol("flask")
        L.poll(lambda: L.vol("flask") > n, 10)
        L.frames(3)
        seen.append(L.state())
    check(len(set(seen)) == 4, "the drops did not land")
    for want in reversed(seen[:-1]):
        L.undo()
        check(L.state() == want, f"{L.state()} is not {want}")
    # Undone while it falls: neither in the flask nor missing from the burette.
    L.js("()=>{__edu.instruments.tapDrop();document.getElementById('undo').click()}")
    time.sleep(3)
    check(L.state() == seen[0], f"a drop undone in the air: {L.state()}")
    return "three drops taken back one at a time; one more undone in the air"


def t03_readings_and_table(L):
    L.rig()
    L.read()
    L.tap(True)
    L.poll(lambda: L.vol("flask") > 2, 25)
    L.tap(False)
    L.frames(5)
    L.read()
    need(L.js("__edu.instruments.rowsData.length") == 1, "no titre in the table")
    L.undo()
    s = L.js("()=>[__edu.instruments.rowsData.length,__edu.instruments.pendingInitialReading!==null]")
    check(s == [0, True], f"rows and open reading after undo: {s}")
    return "the titre goes with the run it measured; the initial reading stays"


def t04_refilling(L):
    L.rig()
    L.js("()=>{const b=__edu.instruments.set.burette;b.scale=30}")
    left = L.js("__edu.instruments.set.burette.remainingCm3")
    a = L.state()
    fill = "i=>__edu.instruments.fillWith([...__lab.itemInfo.values()].find(x=>x.id===i))"
    L.js(fill, "hcl01")
    said = [s for s in L.said("flask") if "run to waste" in s]
    check(len(said) == 1 and f"{left:.1f}" in said[0], f"the waste was not recorded: {said}")
    L.undo()
    check(L.state() == a, "undo did not bring the old solution back")
    L.js(fill, "naoh01")
    check(not [s for s in L.said("flask") if "run to waste" in s], "topping up counted as waste")
    return said[0]


def t05_a_full_flask_runs_over_and_comes_back(L):
    L.rig()
    L.js("()=>{const v=__edu.vessels.flask;__edu.bridge.addMeasured('flask',[...__lab.itemInfo.values()].find(x=>x.id==='water'),250)}")
    L.js("()=>{__edu.instruments.set.burette.scale=10}")
    L.frames(3)
    a = L.state()
    L.tap(True)
    time.sleep(1.5)
    L.tap(False)
    # What left the jet, and not the scale: a burette's scale has a small error of its own.
    ran, waste = L.js("()=>[__edu.recorder.events.filter(e=>e.type==='transfer'&&e.detail.how==='burette').reduce((a,e)=>a+e.detail.deliveredMl,0),__edu.green.wasteMl]")
    check(ran > 0.3 and abs(ran - waste) < 1e-9 and abs(L.scale() - 10 - ran) < 0.05, f"{ran} cm³ ran, {waste} counted as spilt, scale {L.scale()}")
    check(abs(L.vol("flask") - 250) < 1e-5, f"the full flask holds {L.vol('flask')}")
    L.undo()
    check(L.state() == a, f"undone: {L.state()}, was {a}")
    return f"{ran:.2f} cm³ ran over, all of it counted, and undo put it back"


def t06_volumetric_flask_and_balance(L):
    L.kit("balance", "volflask", "beaker250")
    L.js("()=>{__edu.select('na2co3')}")
    tap = "i=>__lab.benchTap({kind:'station',id:i})"
    L.js(tap, "balance")
    s = lambda: L.js("()=>JSON.stringify([+__edu.volVessel.volumeMl.toFixed(6),__edu.volVessel.species['Na2CO3(s)']??0,__edu.volVessel.species['Na+']??0,document.getElementById('hand-text')?.textContent])")
    L.js("()=>document.getElementById('hand-x')?.click()")
    L.js("()=>{__edu.select('naoh')}")
    a = L.js("__edu.volVessel.volumeMl")
    L.js(tap, "volflask")
    L.frames(3)
    b = L.js("__edu.volVessel.volumeMl")
    need(b > a, "nothing went into the volumetric flask")
    L.undo()
    check(L.js("__edu.volVessel.volumeMl") == a, "undo left it in the volumetric flask")
    return f"{b - a:.1f} cm³ into the volumetric flask and back"


def t07_mixed_steps(L):
    """Undo step by step through different things: each state comes back exactly."""
    L.rig()
    L.js("()=>__edu.takeApparatus('volflask')")
    steps = [
        ("dose", "()=>{__edu.setActive('beaker');__edu.select('naoh');document.activeElement?.blur()}", lambda: L.page.keyboard.press("Enter")),
        ("drop", "()=>{__edu.setActive('flask');__edu.instruments.tapDrop()}", None),
        ("volflask", "()=>{__edu.select('cuso4');__lab.benchTap({kind:'station',id:'volflask'})}", None),
        ("refill", "()=>{__edu.instruments.fillWith([...__lab.itemInfo.values()].find(x=>x.id==='hcl01'))}", None),
    ]
    seen = []
    for name, js, then in steps:
        seen.append((name, L.state()))
        L.js(js)
        if then:
            then()
        time.sleep(2.5)
        L.poll(lambda: not L.js("__lab.busy"), 15)
        L.frames(4)
        need(L.state() != seen[-1][1], f"{name} did nothing")
    for name, want in reversed(seen):
        L.undo()
        check(L.state() == want, f"undoing the {name}: {L.state()} is not {want}")
    return "dose, drop, volumetric flask and refill undone in turn"


def t08_filter_into_a_tube(L):
    L.kit("beaker250", "testtubes", "filtration")
    L.fill(100)
    L.js("()=>{const s=document.getElementById('sep-into');s.value='tube0';document.getElementById('sep-filter').click()}")
    L.frames(4)
    lost = L.js("__t.lost()")
    check(L.vol("tube0") == 20 and L.vol() == 0 and abs(lost - 78.95) < 0.006, f"tube {L.vol('tube0')}, beaker {L.vol()}, noted {lost}")
    said = " ".join(L.said())
    check("ran over the brim" in said and "paper keeps about 1" in said, said)
    L.undo()
    check(L.vol() == 100 and L.vol("tube0") == 0, "undo")
    return "100 = 20 in the tube + 1 in the paper + 0.05 on the glass + 78.95 spilt and noted; undone"


def t09_air_in_the_jet(L):
    """Air in the jet leaves the burette before any solution does: the scale falls and the flask gets nothing."""
    L.rig()
    L.js("()=>{const T=__edu.titration;__edu.task.id='tit';T.burette.filled=true;T.burette.bubblesCleared=false;T.bubbleRemaining=0.3}")
    a = L.scale()
    for _ in range(2):
        L.js("()=>__edu.instruments.tapDrop()")
        time.sleep(2)
    left = L.js("__edu.titration.bubbleRemaining")
    check(L.vol("flask") == 0 and 0.07 < L.scale() - a < 0.14 and left < 0.25, f"flask {L.vol('flask')}, scale {a} to {L.scale()}, air {left}")
    check(not [s for s in L.said("flask") if "refused" in s], "the flask was said to refuse it")
    L.undo()
    L.undo()
    check(abs(L.scale() - a) < 1e-6 and L.js("__edu.titration.bubbleRemaining") == 0.3, "undo did not put the air back")
    return "two drops of air: scale fell, flask empty, both undone"


def t10_carried_and_dropped_by_hand(L):
    """A beaker carried to another place, and one let go of past the edge: Undo puts each back where it stood."""
    L.kit("beaker250")
    home, ml = L.pos(), L.vol()
    p = L.find("beaker"); L.down(p); L.move(dict(x=p["x"] - 110, y=p["y"] + 15)); L.wait_held("vesselDrag"); L.settled(); L.up()
    there = L.on_bench(home[1])
    check(G.dist(there, home) > 0.15 and not L.js("__t.fallen()"), f"it was not set down elsewhere: {there}")
    check(not L.js("document.getElementById('undo').disabled"), "moving it is not a step")
    # past the edge
    L.js("""() => { const l = __lab, at = l.beaker.position.clone(); l.layOnFloor('beaker', at.setY(-3)); l.setVesselGone('beaker', true); l.onVesselFallen('beaker'); }"""); L.frames(4)
    check(L.js("__t.fallen()") == ["beaker"], "it did not fall")
    slips = L.js("__edu.recorder.context().safetySlips")
    L.undo(); L.settled()
    check(not L.js("__t.fallen()") and G.dist(L.pos(), there) < 0.02, f"off the floor to {L.pos()}, not {there}")
    check(L.js("__edu.recorder.context().safetySlips") == slips, "undo took the slip off the record")
    L.undo(); L.settled()
    check(G.dist(L.pos(), home) < 0.02 and L.vol() == ml, f"back to {L.pos()}, not {home}")
    L.undo()  # the step before those two is the clothing that the set-up put on
    last = L.js("__edu.recorder.events.filter(e=>e.type==='undo').at(-1).detail.step")
    check(last.endswith("put on"), f"more steps than moves: {last}")
    return "from the floor to its place, and from there to where it began"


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
