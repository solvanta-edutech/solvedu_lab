"""Step 1: the transfer rules in the lab itself. What a refusal does to the glass, the hand and the liquid.

    python3 tests/browser/rules.py http://localhost:4173 [test numbers]

docs/STEP1_RULE_MATRIX.md is the plan, tests/transfer-rules.test.ts checks each cell of it without a page.
"""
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

    def undoable(self):
        return self.js("()=>!document.getElementById('undo').disabled")

    def tilt_over(self, v):
        q = self.over(v)
        self.slide(q, 190)
        self.frames(10)


def t01_glass_with_no_goggles(L):
    L.kit("beaker250", "conical")
    L.fill(150)
    L.gear(False)
    n = L.slips()
    L.take("beaker")
    L.tilt_over("flask")
    time.sleep(3)  # still pressed: it must not ask, and count, again and again
    check(L.vol("flask") == 0 and L.vol() == 150, "it poured with no goggles")
    check(L.slips() == n + 1, f"{L.slips() - n} slips for one try")
    check(len(L.log("ppe-missing")) == 1 and not L.undoable(), "logged more than once, or left an undo step")
    L.up()
    check(L.thing(), "it left the hand")
    time.sleep(3)
    L.tilt_over("flask")
    L.up()
    check(L.slips() == n + 2 and L.vol("flask") == 0, f"a second try later counts as one more: {L.slips() - n}")
    L.gear(True)
    L.tilt_over("flask")
    check(L.poll(lambda: L.vol("flask") > 3, 15), "dressed, and still stopped")
    L.up()
    return "upright, 150 cm³ kept, one slip for each try; dressed, it pours"


def t02_solvent_beside_a_flame(L):
    L.kit("beaker250", "conical", "bunsen")
    L.put("beaker", "acetone", 150)
    L.js("()=>__edu.setActive('beaker')")
    L.flame(True)
    L.take("beaker")
    L.tilt_over("flask")
    time.sleep(1.5)
    check(L.vol("flask") == 0, "propanone was poured beside a lit burner")
    check([e.get("vessel") for e in L.log("flame-rule")] == ["beaker"], str(L.log("flame-rule")))
    L.up()
    L.flame(False)
    L.tilt_over("flask")
    check(L.poll(lambda: L.vol("flask") > 3, 15), "burner off, and still stopped")
    L.up()
    return "stopped by what is in the beaker; burner off, it pours"


def t03_flask_balance_and_boat_need_gear(L):
    L.kit("beaker250", "volflask", "balance")
    L.gear(False)
    vol = lambda: L.js("()=>__edu.volVessel.volumeMl")
    L.js("()=>__edu.select('hcl')")
    L.tap("station", "volflask")
    check(vol() == 0, "acid went into the volumetric flask with no goggles")
    L.gear(True)
    L.tap("station", "volflask")
    check(vol() == 10, f"dressed: {vol()} cm³")
    L.js("()=>{__edu.select(null);__edu.takeStock('oxs');__edu.select('oxs')}")
    L.gear(False)
    L.tap("station", "balance")
    check(not L.log("weigh"), "weighed with no goggles")
    L.gear(True)
    L.tap("station", "balance")
    check(len(L.log("weigh")) == 1, "dressed, and not weighed")
    return "10 cm³ and a portion only once dressed"


def t04_a_refused_cylinder_keeps_its_load(L):
    L.kit("beaker250", "volflask", "cyl50")
    L.tap("handTool", "cyl50")
    L.js("()=>__lab.benchHold({kind:'item',id:'hcl'},true)")
    need(L.poll(lambda: "20" in L.hand(), 20, 0.05), "the cylinder did not fill")
    L.js("()=>__lab.benchHold({kind:'item',id:'hcl'},false)")
    had = L.hand()
    L.gear(False)
    for kind, i in (("station", "volflask"), ("vessel", "beaker")):
        L.tap(kind, i)
        check(L.hand() == had, f"after {i}: {L.hand()}, had {had}")
    check(L.js("()=>__edu.volVessel.volumeMl") == 0 and L.vol() == 0, "something was poured")
    L.gear(True)
    L.tap("station", "volflask")
    v = L.js("()=>__edu.volVessel.volumeMl")
    check(v > 15 and "empty" in L.hand(), f"dressed: {v} cm³, {L.hand()}")
    return f"kept through two refusals, then {v:.1f} cm³ delivered"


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
    L.js("()=>{__lab.benchTap({kind:'handTool',id:'cyl50'});__lab.benchHold({kind:'item',id:'water'},true)}")
    need(L.poll(lambda: "20" in L.hand(), 20, 0.05), "the cylinder did not fill")
    L.js("()=>{__lab.benchHold({kind:'item',id:'water'},false);__edu.glassC.set('beaker',220);__lab.benchTap({kind:'vessel',id:'beaker'})}")
    need(L.poll(lambda: L.vol() > 5, 25), "nothing was delivered")
    c = [e["rule"] for e in L.log("caution")]
    check(c == ["thermal-shock"] and not L.js("()=>__edu.broken.size"), f"cautions {c}, broken {L.js('()=>__edu.broken.size')}")
    L.js("()=>{__edu.bridge.renew('beaker');__lab.benchTap({kind:'handTool',id:'cyl50'});__edu.glassC.set('beaker',220);__edu.select('water');__lab.onReagentPour('water','beaker',5)}")
    check(L.js("()=>__edu.broken.has('beaker')"), "a bottle no longer cracks it as before")
    return "a cylinder: one caution, not broken; a bottle: cracks as it always did"


def t07_weighed_sodium(L):
    L.kit("beaker250", "conical", "balance")
    L.js("()=>{__edu.takeStock('na');__edu.select('na')}")
    L.tap("station", "balance")
    L.js("()=>__edu.select(null)")
    L.js("()=>__edu.setActive('beaker')")
    L.tap("station", "balance")
    need("boat" in L.hand().lower(), f"the boat is not in the hand: {L.hand()}")
    had = L.hand()
    L.put("flask", "water", 60)
    L.tap("vessel", "flask")
    check(L.js("()=>!__edu.vessels.flask.species['Na(s)']") and L.hand() == had, "weighed sodium went into a flask, or left the boat")
    L.put("beaker", "water", 100)
    L.tap("vessel", "beaker")
    check(L.poll(lambda: "boat" not in L.hand().lower(), 5), "a beaker of water was refused")
    return "refused at the flask and kept in the boat; the beaker of water takes it"


TESTS = [t01_glass_with_no_goggles, t02_solvent_beside_a_flame, t03_flask_balance_and_boat_need_gear, t04_a_refused_cylinder_keeps_its_load, t05_stoppered, t06_hot_glass, t07_weighed_sodium]

if __name__ == "__main__":
    H.TESTS, H.Hands = TESTS, Rules
    H.main()
