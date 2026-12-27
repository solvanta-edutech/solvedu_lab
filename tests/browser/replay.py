"""Stage B5: what was done in the real lab, with the real mouse, plays back to the same lab.

    python3 tests/browser/replay.py http://localhost:4173 [test numbers]
"""
import json
import sys
import time

import gestures as G
import undo as U
from gestures import check, need


def same(L, what):
    d = L.js("__edu.replayDifferences()")
    check(d == [], f"{what}: {d[:4]}")
    return L.js("__edu.session.record().journal.length")


def t01_poured_by_hand(L):
    L.kit("beaker250", "conical")
    L.open("naoh")
    L.take("b:naoh")
    q = L.over()
    L.slide(q, 120)
    need(L.poll(lambda: L.vol() > 10, 20), "nothing poured")
    L.up()
    L.page.keyboard.press("Escape")
    L.poll(lambda: not L.js("!!__lab.reagent"), 6)
    n = same(L, "a bottle poured by hand")
    L.take("beaker")
    q = L.over("flask")
    L.slide(q, 200)
    L.poll(lambda: L.vol("flask") > 5, 20)
    L.up()
    L.frames(10)
    n = same(L, "a beaker poured by hand")
    L.undo()
    return f"the same after pouring twice and undoing: {same(L, 'undo')} entries, {n} before the undo"


def t02_titration_tools(L):
    L.rig()
    L.js("()=>__edu.select('phth')")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    time.sleep(3)
    L.tap(True)
    need(L.poll(lambda: L.vol("flask") > 3, 30), "the burette did not run")
    L.tap(False)
    L.js("()=>__edu.instruments.tapDrop()")
    time.sleep(2)
    same(L, "burette")
    L.undo()
    L.js("()=>{__edu.takeApparatus('volflask');__edu.takeApparatus('balance');__edu.select('na2co3');for(let i=0;i<3;i++)__lab.benchTap({kind:'station',id:'balance'})}")
    L.js("()=>{__edu.select('water');__lab.benchHold({kind:'station',id:'volflask'},true)}")
    need(L.poll(lambda: L.js("__edu.volVessel.volumeMl") > 20, 40), "no water went in")
    L.js("()=>__lab.benchHold({kind:'station',id:'volflask'},false)")
    return f"burette, drop, undo, balance and volumetric flask: {same(L, 'volumetric flask')} entries"


def t03_heat_room_and_waiting(L):
    L.kit("beaker250", "hotplate")
    L.js("()=>{const w=[...__lab.itemInfo.values()].find(x=>x.id==='water');__edu.bridge.addMeasured('beaker',w,50)}")
    L.js("()=>document.getElementById('reset').click()")
    L.js("()=>{__edu.setLabPlace('nairobi');const w=[...__lab.itemInfo.values()].find(x=>x.id==='water');__edu.bridge.addMeasured('beaker',w,60)}")
    L.js("""()=>{document.querySelector('.place-row [data-place=hotplate]').click();const s=document.getElementById('hp-level');s.value='high';s.dispatchEvent(new Event('change',{bubbles:true}))}""")
    ok = L.poll(lambda: L.js("__edu.vessels.beaker.tempC") > 27, 60)
    c = L.js("__edu.vessels.beaker.tempC")
    need(ok, f"it was not heated: {c}")
    n = same(L, 'heating')
    # Last, because the ledger does not forget it: water from nowhere is still from nowhere after the beaker is washed.
    L.fill(50)  # written straight into the vessel by the test, past the bridge: the replay must notice
    check(L.js("__edu.replayDifferences().length") > 0, "a change behind the bridge went unnoticed")
    check(not L.js("__edu.audit().ok"), "the ledger did not notice water from nowhere")
    return f"washed, moved to Nairobi, heated to {c:.1f} °C: {n} entries"


def t04_seed_and_log(L):
    a = L.js("[__edu.session.seed, __edu.set.seed]")
    check(a[0] == a[1], f"two seeds: {a}")
    L.kit("beaker250")
    L.js("()=>__edu.select('hcl')")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    L.poll(lambda: L.vol() > 1, 20)
    log = json.loads(L.js("JSON.stringify(__edu.recorder.toJSON())"))
    p = [x for x in log["actions"] if x["type"] == "pour"]
    check(len(p) == 1 and p[0]["substance"] == "hcl" and p[0]["quantity"] == {"value": 10, "unit": "cm³"} and p[0]["equipment"]["to"] == "beaker" and p[0]["outcome"]["result"] == "done" and p[0]["tick"] > 0 and "goggles" in p[0]["conditions"]["ppe"], f"{p}")
    check(log["session"]["journal"] and log["session"]["start"]["model"] and "measuring" in log["bench"], "session missing from the export")
    return f"model {log['session']['start']['model']}, seed {a[0]}, {len(log['actions'])} action records"


U.TESTS = [v for k, v in sorted(globals().items()) if k[0] == "t" and k[1:3].isdigit()]

if __name__ == "__main__":
    U.main()
