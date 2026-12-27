"""Stage 1: permission and hazards in the lab itself. Danger warns and goes ahead; only a stopper refuses.

    python3 tests/browser/rules.py http://localhost:4173 [test numbers]

docs/STAGE1_RULE_MATRIX.md is the plan, tests/transfer-rules.test.ts checks each cell of it without a page.
"""
import re
import sys
import time

import holding as H
from gestures import check, need


class Rules(H.Hands):
    def gear(self, on):
        # The buttons on screen, which leave what is in the hand alone.
        self.js("on=>document.querySelectorAll('#wearing [data-wear]').forEach(x=>(x.getAttribute('aria-pressed')==='true')!==on&&x.click())", on)
        self.frames(2)

    def put(self, v, item, ml):
        need(self.js("([v,i,ml])=>__edu.bridge.addMeasured(v,__edu.instruments.items.find(x=>x.id===i),ml).ok", [v, item, ml]), f"could not put {item} in the {v}")

    def flame(self, on):
        self.js("()=>__lab.onBurner()")
        need(self.log("burner")[-1]["on"] == on, "the burner did not change")

    def slips(self):
        return self.js("()=>+document.getElementById('ppe').textContent.match(/slips: (\\d+)/)?.[1] || +document.body.textContent.match(/Safety slips: (\\d+)/)[1]")

    def tap(self, kind, i=None):
        return self.js("([k,i])=>__lab.benchTap({kind:k,id:i})", [kind, i])

    def hand(self):
        return self.js("()=>document.getElementById('hand').hidden?'':document.getElementById('hand-text').innerText")

    def notes(self):
        return self.js("()=>[...document.querySelectorAll('#obs li, #obs div, #obs p')].map(x=>x.textContent)")

    def splashed(self):
        # A hard pour splashes, as it always has; the engine says how much of it was lost.
        return sum(float(m) for v in ("beaker", "flask") for t in self.said(v) for m in re.findall(r"([\d.]+) cm³ splashed out", t))

    def undoable(self):
        return self.js("()=>!document.getElementById('undo').disabled")

    def tilt_over(self, v):
        q = self.over(v)
        self.slide(q, 190)
        self.frames(10)


def filled_to_20(L):
    """At least 20 cm³ in the cylinder. It rises by more than 1 cm³ between looks, so the reading may never be 20 itself."""
    def shown():
        m = re.search(r"cylinder: ([\d.]+) cm³", L.hand())
        return float(m[1]) if m else 0
    return L.poll(lambda: shown() >= 20, 20, 0.05)


def t01_glass_with_no_goggles(L):
    L.kit("beaker250", "conical")
    L.fill(150)
    L.gear(False)
    n = L.slips()
    L.take("beaker")
    L.tilt_over("flask")
    check(L.poll(lambda: L.vol("flask") > 3, 15), "it did not pour with no goggles")
    time.sleep(3)  # still pressed: one long pour
    L.up()
    check(L.slips() == n + 1, f"{L.slips() - n} slips for one long pour")
    h = L.log("hazard")
    check([x["hazard"] for x in h] == ["ppe"] and h[0]["slip"] and h[0]["missing"] == ["goggles", "coat"], str(h))
    check(L.js("()=>Object.entries(__lab.gear.glows).filter(([k,g])=>g.visible).map(([k])=>k).sort().join()") == "coat,goggles", "what is missing does not glow")
    check(L.thing(), "the warning took the glass out of the hand")
    lost = L.splashed()
    check(abs(L.vol() + L.vol("flask") + lost - 150) < 0.3, f"{L.vol()} and {L.vol('flask')} cm³, and {lost} splashed out, of 150")
    time.sleep(2)
    L.tilt_over("flask")
    time.sleep(1.5)
    L.up()
    check(L.slips() == n + 1, f"still undressed, and it counted again: {L.slips() - n}")
    L.gear(True)
    L.gear(False)
    L.fill(150)
    L.js("()=>__edu.bridge.renew('flask')")
    v = L.vol("flask")
    L.tilt_over("flask")
    need(L.poll(lambda: L.vol("flask") > v + 0.2, 15), f"nothing more was poured: {L.vol()} cm³ left, gear {L.js('()=>[...document.querySelectorAll(`#wearing [data-wear]`)].map(x=>x.getAttribute(`aria-pressed`)).join()')}, in the hand {L.thing()}")
    L.up()
    check(L.slips() == n + 2, f"dressed and undressed again is a new danger: {L.slips() - n}")
    return "it pours; one slip until dressed, then another"


def t02_solvent_beside_a_flame(L):
    L.kit("beaker250", "conical", "bunsen")
    L.put("beaker", "acetone", 150)
    L.js("()=>__edu.setActive('beaker')")
    n = L.slips()
    L.flame(True)
    check(L.poll(lambda: L.slips() == n + 1, 8), "a solvent open beside a lit burner was not noticed")
    L.take("beaker")
    L.tilt_over("flask")
    check(L.poll(lambda: L.vol("flask") > 3, 15), "it did not pour")
    time.sleep(1.5)
    L.up()
    h = [x for x in L.log("hazard") if x["hazard"] == "flame"]
    check(len(h) == 1 and h[0]["vessel"] == "beaker" and h[0]["shows"] == "not-modelled", str(h))
    check(L.slips() == n + 1, f"{L.slips() - n} slips for one danger")
    check("does not simulate fire" in " ".join(L.notes()), "it was not said that fire is not simulated")
    L.flame(False)
    L.flame(True)
    check(L.poll(lambda: L.slips() == n + 2, 8), "lit again is a new danger")
    L.flame(False)
    return "noticed standing, poured, one slip; lit again, another"


def t03_flask_and_balance_without_gear(L):
    L.kit("beaker250", "volflask", "balance")
    L.gear(False)
    n = L.slips()
    vol = lambda: L.js("()=>__edu.volVessel.volumeMl")
    L.js("()=>__edu.select('hcl')")
    L.tap("station", "volflask")
    check(vol() == 10, f"{vol()} cm³ in the volumetric flask")
    L.js("()=>{__edu.select(null);__edu.takeStock('oxs');__edu.select('oxs')}")
    L.tap("station", "balance")
    check(len(L.log("weigh")) == 1, "not weighed")
    check(L.slips() == n + 1, f"{L.slips() - n} slips")
    return "both done; one slip for going undressed"


def t04_a_cylinder_without_gear(L):
    L.kit("beaker250", "volflask", "cyl50")
    L.gear(False)
    L.tap("handTool", "cyl50")
    L.js("()=>__lab.benchHold({kind:'item',id:'hcl'},true)")
    need(filled_to_20(L), "the cylinder did not fill")
    L.js("()=>__lab.benchHold({kind:'item',id:'hcl'},false)")
    had = L.js("()=>__edu.recorder.events.filter(e=>e.type==='cylinder-fill').pop().detail.recorded")
    L.tap("station", "volflask")
    v = L.js("()=>__edu.volVessel.volumeMl")
    check(abs(v - float(had)) < 1.5 and "empty" in L.hand(), f"{v} cm³ of {had}, {L.hand()}")
    return f"filled and emptied, {v:.1f} cm³"


def t05_stoppered(L):
    L.kit("beaker250", "conical", "burette", "testtubes")
    L.put("flask", "water", 40)
    L.js("()=>__edu.bridge.seal('flask')")
    L.js("()=>{__edu.setActive('flask')}")
    L.js("()=>{const s=document.getElementById('tube-pick');s.value='tube0';document.getElementById('tube-pour').click()}")
    check(L.vol("tube0") == 0 and L.vol("flask") == 40, "poured out of a stoppered flask")
    check(L.js("()=>{__edu.select('naoh');return __lab.onReagentPour('naoh','flask',5)}") is False, "a bottle poured into it")
    L.js("()=>{__edu.select('naoh');__lab.benchTap({kind:'buretteTube'})}")
    scale = L.js("()=>__edu.set.burette.scale")
    n = len(L.log("warning"))
    slips = L.slips()
    L.js("()=>__lab.benchHold({kind:'buretteTap'},true)")
    time.sleep(2)
    L.js("()=>__lab.benchHold({kind:'buretteTap'},false)")
    check(abs(L.js("()=>__edu.set.burette.scale") - scale) < 1e-9 and L.vol("flask") == 40, "the burette ran into a stoppered flask")
    check(len(L.log("warning")) - n <= 2, f"said {len(L.log('warning')) - n} times")
    check(L.slips() == slips, "a stopper is not a safety slip")
    L.js("()=>__edu.bridge.unseal('flask')")
    L.js("()=>__lab.benchHold({kind:'buretteTap'},true)")
    check(L.poll(lambda: L.vol("flask") > 40.2, 10), "open, and it does not run")
    L.js("()=>__lab.benchHold({kind:'buretteTap'},false)")
    return "nothing in or out by panel, bottle or burette; open, it runs"



def t06_hot_glass(L):
    L.kit("beaker250", "cyl50")
    n = L.slips()
    L.js("()=>{__lab.benchTap({kind:'handTool',id:'cyl50'});__lab.benchHold({kind:'item',id:'water'},true)}")
    need(filled_to_20(L), "the cylinder did not fill")
    L.js("()=>{__lab.benchHold({kind:'item',id:'water'},false);__edu.glassC.set('beaker',400);__lab.benchTap({kind:'vessel',id:'beaker'})}")
    need(L.poll(lambda: L.vol() > 5, 25), "nothing was delivered")
    L.js("()=>{__edu.bridge.renew('beaker');__lab.benchTap({kind:'handTool',id:'cyl50'})}")
    L.js("()=>__edu.glassC.set('beaker',25)")  # empty glass takes minutes to cool
    time.sleep(6)
    L.js("()=>{__edu.glassC.set('beaker',400);__edu.select('water');__lab.onReagentPour('water','beaker',5)}")
    check(L.vol() == 5, f"the bottle gave {L.vol()} cm³")
    time.sleep(1.5)
    c = [e["hazard"] for e in L.log("hazard")]
    check(c == ["thermal-shock", "thermal-shock"], f"warned {c}")
    check(not L.log("glass-broken") and L.slips() == n, "it broke, or cost a slip")
    return "400 °C glass: warned by a cylinder and a bottle, never broken, no slip"


def t07_weighed_sodium(L):
    L.kit("beaker250", "conical", "balance")
    L.js("()=>{__edu.takeStock('na');__edu.select('na')}")
    L.tap("station", "balance")
    L.js("()=>__edu.select(null)")
    L.js("()=>__edu.setActive('beaker')")
    L.tap("station", "balance")
    need("boat" in L.hand().lower(), f"the boat is not in the hand: {L.hand()}")
    L.put("flask", "water", 60)
    n = L.slips()
    L.tap("vessel", "flask")
    check(L.poll(lambda: "boat" not in L.hand().lower(), 5), "the boat was not tipped")
    check(L.slips() == n + 1, f"{L.slips() - n} slips")
    check(L.poll(lambda: L.js("()=>(__edu.vessels.flask.species['OH-']??0)>1e-5"), 15), "sodium in water did not react")
    # The other way round: sodium in a dry beaker, then water on it.
    L.js("()=>{__edu.setActive('beaker');__edu.select('na')}")
    L.js("()=>{__edu.bridge.add('beaker',__edu.instruments.items.find(x=>x.id==='na'));__edu.select('water');__lab.onReagentPour('water','beaker',5)}")
    check(L.slips() == n + 2, f"water onto sodium: {L.slips() - n} slips")
    L.js("()=>__lab.onReagentPourEnd()")
    return "into a flask: warned, one slip, and it reacts; water onto dry sodium: the same"


def t08_sodium_in_propanone(L):
    L.kit("beaker250")
    L.js("()=>{__edu.takeStock('acetone');__edu.takeStock('na')}")
    L.put("beaker", "acetone", 60)
    n = L.slips()
    L.js("()=>{__edu.setActive('beaker');__edu.select('na')}")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    check(L.poll(lambda: L.js("()=>(__edu.vessels.beaker.species['Na(s)']??0)>0"), 20), "the sodium did not go in")
    time.sleep(4)
    s = L.js("()=>({...__edu.vessels.beaker.species,T:__edu.vessels.beaker.tempC,gas:Object.keys(__edu.vessels.beaker.openGas)})")
    check(abs(s["Na(s)"] - 0.0022) < 1e-12 and not s.get("Na+") and not s.get("OH-") and s["gas"] == [] and abs(s["T"] - 25) < 0.5, str(s))
    h = L.log("hazard")
    check(len(h) == 1 and h[0]["shows"] == "not-modelled" and L.slips() == n, str(h))
    r = L.js("()=>__lab.onSplintTest('beaker','lit',0)")
    check(r["outcome"] == "unknown", str(r))
    L.js("()=>document.getElementById('undo').click()")
    L.frames(4)
    check(L.js("()=>!__edu.vessels.beaker.species['Na(s)']") and abs(L.vol() - 60) < 1e-9, "undo did not take it out again")
    check(L.js("__edu.replayDifferences()") == [], "it does not play back the same")
    return "goes in, stays sodium, no gas, no heat; undone, and plays back the same"


def t09_what_does_not_fit_runs_over(L):
    L.kit("beaker250", "conical", "burette", "testtubes", "cyl50", "volflask", "pipette25")
    waste = lambda: L.js("()=>__edu.green.wasteMl")
    out = []

    def goes(what, v, act, done, given):
        a, w, u = L.js("v=>(v==='volflask'?__edu.volVessel:__edu.vessels[v]).volumeMl", v), waste(), L.js("()=>document.getElementById('undo').disabled")
        given0 = given() if callable(given) else 0
        act()
        check(L.poll(lambda: waste() > w and done(), 25), f"{what}: nothing ran over")
        L.frames(4)
        b = L.js("v=>(v==='volflask'?__edu.volVessel:__edu.vessels[v]).volumeMl", v)
        ml = given() - given0 if callable(given) else given
        check(abs((b - a) + (waste() - w) - ml) < 1e-6, f"{what}: {b - a} landed and {waste() - w} spilt of {ml}")
        said = L.said(v) if v != "volflask" else L.js("()=>__edu.volVessel.observations.map(o=>o.text)")
        check(any("ran over the brim" in s for s in said), f"{what}: not said")
        check(any(e.get("reason") == "overflow" and e.get("accepted") for e in L.log("warning")), f"{what}: not logged")
        out.append(f"{what} {b - a:.1f}+{waste() - w:.1f}")

    L.put("tube0", "water", 15)
    L.js("()=>{__edu.setActive('tube0');__edu.select('hcl');document.activeElement?.blur()}")
    goes("dose", "tube0", lambda: L.page.keyboard.press("Enter"), lambda: not L.js("()=>__lab.busy"), 10)
    L.js("()=>document.getElementById('undo').click()")
    L.frames(4)
    check(abs(L.vol("tube0") - 15) < 1e-9 and waste() == 0, f"undo: {L.vol('tube0')} cm³, {waste()} wasted")
    L.js("()=>{__edu.select(null);__lab.benchTap({kind:'handTool',id:'cyl50'});__lab.benchHold({kind:'item',id:'hcl'},true)}")
    need(filled_to_20(L), "the cylinder did not fill")
    L.js("()=>__lab.benchHold({kind:'item',id:'hcl'},false)")
    L.tap("vessel", "tube0")
    check(L.poll(lambda: L.log("transfer") and L.log("transfer")[-1].get("spiltMl"), 25), "cylinder: nothing ran over")
    e = L.log("transfer")[-1]
    check(abs(e["volumeAfter"] - e["volumeBefore"] + e["spiltMl"] - e["volumeMl"]) < 1e-6 and L.vol("tube0") <= 20, str(e))
    out.append(f"cylinder {e['volumeAfter'] - e['volumeBefore']:.1f}+{e['spiltMl']:.1f}")
    L.js("()=>__lab.benchTap({kind:'handTool',id:'cyl50'})")
    # The burette: a held tap goes on running over until it is let go.
    L.js("()=>{__edu.instruments.fillWith(__edu.instruments.items.find(x=>x.id==='naoh01'))}")
    L.put("flask", "water", 249)
    L.js("()=>__edu.setActive('flask')")
    n = len(L.log("warning"))
    scale = lambda: L.js("__edu.instruments.set.burette.scale")
    run = lambda: sum(x.get("deliveredMl", 0) for x in L.log("transfer") if x["how"] == "burette")
    s0 = scale()

    def tap():
        L.js("()=>__lab.benchHold({kind:'buretteTap'},true)")
        L.poll(lambda: scale() - s0 > 4, 20)
        L.js("()=>__lab.benchHold({kind:'buretteTap'},false)")
    goes("burette", "flask", tap, lambda: True, run)
    check(len(L.log("warning")) == n + 1, f"one held tap, {len(L.log('warning')) - n} entries")
    L.js("()=>document.getElementById('undo').click()")
    L.frames(4)
    check(abs(L.vol("flask") - 249) < 1e-9 and abs(scale() - s0) < 1e-9, "undo did not put the burette and the flask back")
    # The volumetric flask is filled past its neck.
    L.js("()=>{for(let i=0;i<29;i++)__edu.bridge.addMeasured('volflask',__edu.instruments.items.find(x=>x.id==='water'),10.2);__edu.select('hcl')}")
    goes("volumetric flask", "volflask", lambda: L.tap("station", "volflask"), lambda: True, 10)
    check(L.js("__edu.replayDifferences()") == [], "it does not play back the same")
    return "landed+spilt cm³: " + ", ".join(out)


def t10_every_route_goes_undressed(L):
    """All 15 routes, with no goggles and the burner lit. Each goes ahead, and nothing is lost."""
    L.kit("beaker250", "conical", "burette", "testtubes", "cyl50", "pipette25", "volflask", "balance", "bunsen", "filtration")
    L.gear(False)
    L.flame(True)
    J = L.js
    find = "const I=i=>__edu.instruments.items.find(x=>x.id===i);"
    vols = lambda: J("()=>['beaker','flask','tube0','tube1','tube2'].reduce((a,v)=>a+__edu.vessels[v].volumeMl,__edu.volVessel.volumeMl)")
    done = []

    def ok(route, cond):
        check(L.poll(cond, 25), f"{route} did not go ahead: {L.notes()[-2:]}")
        done.append(route)

    J("()=>{__edu.setActive('beaker');__edu.select('hcl')}")
    J("()=>{__lab.onReagentPour('hcl','beaker',30);__lab.onReagentPourEnd()}")
    ok("bottle", lambda: L.vol() == 30)
    J("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    ok("dose", lambda: L.vol() == 40)
    L.poll(lambda: not J("()=>__lab.busy"), 15)
    J("()=>{__edu.select(null);__lab.benchTap({kind:'handTool',id:'pipette25'});__lab.benchTap({kind:'item',id:'acetone'})}") if J("()=>{__edu.takeStock('acetone');return true}") else None
    ok("fill-tool", lambda: L.log("pipette-fill"))
    J("()=>__lab.benchTap({kind:'vessel',id:'flask'})")
    ok("tool", lambda: L.vol("flask") > 24)
    J("()=>__lab.benchTap({kind:'handTool',id:'pipette25'})")
    J("()=>{" + find + "__edu.instruments.fillWith(I('naoh01'))}")
    ok("fill-burette", lambda: J("__edu.instruments.buretteFilled"))
    v = L.vol("flask")
    J("()=>__edu.instruments.tapDrop()")
    ok("burette", lambda: L.vol("flask") > v)
    J("()=>__edu.select('hcl')")
    L.tap("station", "volflask")
    ok("volflask", lambda: J("__edu.volVessel.volumeMl") == 10)
    J("()=>{__edu.select(null);__edu.takeStock('oxs');__edu.select('oxs')}")
    L.tap("station", "balance")
    ok("weigh", lambda: L.log("weigh"))
    J("()=>__edu.select(null)")
    L.tap("station", "balance")
    L.tap("station", "volflask")
    ok("boat", lambda: L.log("transfer-solid"))
    a = vols()
    r = J("()=>{const m=__lab.onVesselPour('beaker','tube0',5,2);__lab.onVesselPourEnd();return m}")
    ok("glass", lambda: abs(L.vol("tube0") - 5) < 1e-6)
    J("()=>{__edu.setActive('beaker');document.getElementById('tube-pick').value='tube1';document.getElementById('tube-ml').value='5';document.getElementById('tube-pour').click()}")
    ok("panel-pour", lambda: L.vol("tube1") > 0)
    check(abs(vols() - a) < 1e-6, f"{a - vols()} cm³ was lost between vessels")
    b = L.vol()
    J("()=>{__lab.onVesselPour('beaker','waste',5,2);__lab.onVesselPourEnd()}")
    ok("drain", lambda: abs(b - L.vol() - 5) < 1e-6)
    J("()=>{__edu.setActive('beaker');document.getElementById('sep-filter').click()}")
    ok("panel-separate", lambda: L.log("separate") and L.log("separate")[-1]["what"] == "filter")
    J("()=>__edu.bridge.renew('flask')")
    J("()=>__edu.titration.deps.pipetteAcid()")
    ok("guided-acid", lambda: L.vol("flask") > 24)
    v = L.vol("flask")
    J("()=>__edu.titration.deps.addIndicatorDrop()")
    ok("guided-indicator", lambda: L.vol("flask") > v)
    check(len(set(done)) == 15, f"{len(set(done))} routes")
    h = {x["hazard"] for x in L.log("hazard")}
    check({"ppe", "flame"} <= h, str(h))
    check(not [e for e in L.log("warning") if e.get("accepted") is False], f"something was refused: {L.log('warning')}")
    check(J("__edu.replayDifferences()") == [], "it does not play back the same")
    return "all 15 went ahead, nothing refused, and they play back the same"


TESTS = [t01_glass_with_no_goggles, t02_solvent_beside_a_flame, t03_flask_and_balance_without_gear, t04_a_cylinder_without_gear, t05_stoppered, t06_hot_glass, t07_weighed_sodium, t08_sodium_in_propanone, t09_what_does_not_fit_runs_over, t10_every_route_goes_undressed]

if __name__ == "__main__":
    H.TESTS, H.Hands = TESTS, Rules
    H.main()
