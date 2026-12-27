"""Stage B2: things stay in the hand between presses. Real mouse, wheel, keyboard and touch against a built lab.

    python3 tests/browser/holding.py http://localhost:4173 [test numbers]
"""
import os
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

import gestures as G
from gestures import Fail, Setup, check, dist, need

# Splash notes round each splash to 0.01 cm³ before they are added up, so a total can be out by a little.
ROUND = 0.06


class Hands(G.Lab):
    def __init__(self, browser, touch=False, keep="on"):
        super().__init__(browser, touch, keep)
        self.m = self.page.mouse

    def thing(self):
        return self.js("__lab.hand.thing?.name ?? null")

    def reagent(self):
        return self.js("(()=>{const b=__lab.reagent;return b&&!b.releasing?{id:b.id,target:b.target,tilt:b.tilt,rate:b.rate}:null})()")

    def bars(self):
        return self.js("['.heldbar','.contextbar'].filter(s=>{const e=document.querySelector(s);return e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getClientRects().length>0&&Number(getComputedStyle(e).opacity)>0.05&&e.getBoundingClientRect().bottom>0})")

    def log(self, kind):
        return self.js("k=>__edu.recorder.events.filter(e=>e.type===k).map(e=>e.detail)", kind)

    def said(self, v="beaker"):
        return self.js("v=>__edu.vessels[v].observations.map(o=>o.text)", v)

    def click(self, p, button="left"):
        self.m.move(p["x"], p["y"], steps=4)
        self.frames(2)
        self.m.click(p["x"], p["y"], button=button)
        self.frames(3)

    def over(self, v="beaker"):
        q = self.mouth(v)
        self.move(q, 10)
        self.frames(3)
        return q

    def take(self, n):
        self.click(self.find(n))
        need(self.poll(self.thing, 6), f"a click did not pick {n} up")

    def slide(self, p, px, steps=10):
        """Press at p and slide up by px (still pressed at the end)."""
        self.m.move(p["x"], p["y"])
        self.m.down()
        for i in range(1, steps + 1):
            self.m.move(p["x"], p["y"] - px * i / steps)
            self.frames(1)

    def still(self, fn, secs=1.2):
        a = fn()
        time.sleep(secs)
        return abs(fn() - a) < 1e-9

    def fill(self, ml, v="beaker"):
        self.js("([v,ml])=>{const x=__edu.vessels[v];x.volumeMl=ml;__edu.setActive(v)}", [v, ml])
        self.frames(3)

    def open(self, b):
        self.click(self.find("b:" + b), "right")
        need(self.poll(lambda: self.js("b=>__lab.isOpen(b)", b), 6), f"{b} did not open")
        self.frames(12)


# ------------------------------------------------------------- mouse and touchpad

def t01_click_carry_click(L):
    L.kit("beaker250")
    home, cam = L.pos(), L.cam()
    L.take("beaker")
    check(not L.bars(), f"a bar is on screen: {L.bars()}")
    seen = []
    for at in ((0.9, 1.0), (-0.9, 0.9)):
        L.move(L.scr(at[0], 0, at[1]), 8)
        seen.append(L.settled())
    check(seen[1][0] < -0.6 and seen[0][0] > 0.5, f"the beaker does not follow the pointer: {seen}")
    check(seen[1][1] > home[1] + 0.2, "it is dragged along the bench, not lifted")
    L.cam_same(cam, "while carrying")
    L.click(L.scr(-0.9, 0, 0.9))
    p = L.on_bench(home[1])
    check(L.thing() is None and dist(p[::2], (-0.9, 0.9)) < 0.25, f"stands at {G.f(p)}, clicked -0.9, 0.9")
    return f"followed the pointer with no button pressed, set down at {G.f(p)}, no bar"


def t02_pour_by_hold_and_slide(L):
    L.kit("beaker250", "conical")
    L.fill(150)
    L.take("beaker")
    q = L.over("flask")
    need(L.js("__lab.vesselDrag?.target") == "flask", "not over the flask")
    check(L.vol("flask") == 0, "it pours before it is tipped")
    L.slide(q, 190)
    ok = L.poll(lambda: L.vol("flask") > 3, 15)
    L.up()
    L.frames(20)
    a = L.vol("flask")
    check(ok, "nothing was poured")
    check(L.still(lambda: L.vol("flask")), "still pouring after letting go")
    total = L.vol() + a + L.js("__t.lost()")
    check(abs(total - 150) < ROUND, f"volume not conserved: {total}")
    check(L.thing(), "it left the hand when the button came up")
    return f"{a:.1f} cm³ poured, stopped on release, {total:.3f} cm³ in all"


def t03_scroll_pours_and_levels(L):
    L.kit("beaker250", "conical")
    L.open("naoh")
    L.take("b:naoh")
    cam = L.cam()
    L.over()
    for _ in range(4):
        L.m.wheel(0, 50)
        L.frames(1)
    check(L.poll(lambda: L.vol() > 1, 10), f"scrolling did not pour ({L.reagent()})")
    for _ in range(12):
        L.m.wheel(0, -40)
    L.frames(20)
    check(L.reagent()["rate"] == 0 and L.still(L.vol), "scrolling back (and on past level) did not stop it")
    time.sleep(0.6)
    for _ in range(4):
        L.m.wheel(0, 50)
    need(L.poll(lambda: L.reagent()["rate"] > 0, 5), "did not tip a second time")
    time.sleep(6)
    check(L.reagent()["rate"] == 0 and L.still(L.vol), "a pour left alone never stops")
    v = L.vol()
    for _ in range(10):
        L.m.wheel(0, -60)
    L.frames(10)
    check(L.vol() == v, "scrolling back after it had levelled by itself poured more")
    L.cam_same(cam, "while scrolling with a bottle in the hand")
    return f"tipped, levelled and stopped by itself when left alone at {L.vol():.1f} cm³"


def t04_edge_never_drops_a_clicked_glass(L):
    L.kit("beaker250")
    L.take("beaker")
    p = L.scr(0, 0, 2.6)
    L.move(dict(x=p["x"], y=min(p["y"], L.h - 60)), 8)
    L.m.click(p["x"], min(p["y"], L.h - 60))
    L.frames(20)
    check(not L.js("__t.broken()"), "the beaker fell and broke")
    L.page.keyboard.press("Escape")
    L.on_bench()
    return "a click past the edge does not drop it; Esc puts it back"


def t05_blur_while_tipped(L):
    L.kit("beaker250", "conical")
    L.fill(120)
    L.take("beaker")
    L.over("flask")
    for _ in range(9):
        L.m.wheel(0, 60)
        L.frames(1)
    need(L.poll(lambda: L.vol("flask") > 1, 12), "did not pour")
    L.js("window.dispatchEvent(new Event('blur'))")
    L.frames(20)
    a = L.vol("flask")
    check(L.still(lambda: L.vol("flask")), "goes on pouring with the window left")
    check(abs(L.vol() + a + L.js("__t.lost()") - 120) < ROUND, f"volume lost: {L.vol()} + {a} + {L.js('__t.lost()')}, {L.said()} {L.said('flask')}")
    return f"stopped at {a:.1f} cm³, nothing lost"


def t06_closed_open_pour_undo(L):
    L.kit("beaker250")
    L.take("b:naoh")
    q = L.over()
    L.slide(q, 170)
    L.frames(20)
    L.up()
    check(L.vol() == 0, "it poured through the cap")
    L.m.click(q["x"], q["y"], button="right")
    check(L.poll(lambda: L.js("__lab.isOpen('naoh')"), 5), "a right click did not open it")
    L.frames(15)
    L.slide(q, 110)
    need(L.poll(lambda: L.vol() > 5, 12), "did not pour once open")
    L.up()
    L.frames(20)
    v = L.vol()
    check(L.still(L.vol), "still pouring after letting go")
    pours = L.log("pour")
    check(len(pours) == 1 and abs(pours[0]["volumeMl"] - v) < 0.02, f"log: {pours}")
    notes = [s for s in L.said() if "poured in" in s]
    check(len(notes) == 1 and f"{v:.1f}" in notes[0], f"notes: {notes}")
    na = L.js("__edu.vessels.beaker.amounts?.['Na+'] ?? Object.entries(__edu.vessels.beaker).filter(([k,x])=>x&&x['Na+']).map(([k,x])=>x['Na+'])[0]")
    check(na is None or abs(na - v / 1000) < 1e-5, f"{na} mol Na+ in {v} cm³ of 1.0 M")
    L.click(L.scr(1.3, 0, 1.1))
    need(L.poll(lambda: L.thing() is None, 5), "not put back")
    L.js("document.getElementById('undo').click()")
    L.frames(5)
    check(L.vol() == 0, f"one undo left {L.vol()} cm³")
    return f"{v:.1f} cm³, {na} mol Na+, one log line, one note, one undo step"


def t07_cap_by_key_and_by_mouse(L):
    L.kit("beaker250")
    where = lambda: L.js("(()=>{const c=__lab.capOf('naoh');c.updateWorldMatrix(true,false);return __lab.root.worldToLocal(__lab.camera.position.clone().setFromMatrixPosition(c.matrixWorld)).toArray()})()")
    a = where()
    p = L.find("b:naoh")
    L.move(p)
    L.frames(4)
    L.page.keyboard.press("o")
    check(L.poll(lambda: L.js("__lab.isOpen('naoh')"), 4), "O did not open the bottle under the pointer")
    b = L.settle(where, 1e-4)
    check(dist(a, b) > 0.1, "the cap did not move")
    L.click(p, "right")
    check(L.poll(lambda: not L.js("__lab.isOpen('naoh')"), 4), "a right click did not close it")
    L.poll(lambda: not L.js("__lab.caps.size"), 6)
    check(dist(a, L.settle(where, 1e-4)) < 1e-3, "the cap is not back on the bottle")
    check(L.thing() is None and len(L.log("open-bottle")) == 1 and len(L.log("close-bottle")) == 1, "log or hand wrong")
    return f"cap moved {dist(a, b):.2f} and back"


def t08_drops(L):
    L.kit("beaker250")
    L.fill(20)
    L.take("b:phth")
    q = L.over()
    for _ in range(3):
        L.m.click(q["x"], q["y"])
        L.poll(lambda: not L.js("__lab.drops.length"), 6)
        L.frames(3)
    check(abs(L.vol() - 20.15) < 1e-6, f"three clicks gave {L.vol() - 20:.3f} cm³")
    L.m.down()
    L.poll(lambda: L.vol() > 20.3, 25)
    L.up()
    L.poll(lambda: not L.js("__lab.drops.length"), 6)
    n = round((L.vol() - 20.15) / 0.05)
    check(n >= 3 and L.still(L.vol), f"holding gave {n} drops")
    return f"3 clicks = 3 drops; held down = {n} drops"


def t09_solid_needs_open_jar(L):
    L.kit("beaker250")
    L.fill(50)
    jar = L.find("b:na2co3")
    L.click(jar)
    check(L.thing() is None and L.js("!__lab.bottleDrag"), "took a portion through the lid")
    L.open("na2co3")
    L.take("b:na2co3")
    q = L.over()
    need(L.js("__lab.bottleDrag?.target") == "beaker", "the spatula is not over the beaker")
    L.m.click(q["x"], q["y"])
    check(L.poll(lambda: any(e.get("accepted", True) for e in L.log("pour")), 15), f"nothing dropped in: {L.said()}")
    L.poll(lambda: not L.js("__lab.busy"), 10)
    check(len(L.log("pour")) == 1 and L.thing() is None, f"log {L.log('pour')}")
    return f"refused closed, one portion open: {L.said()[-1][:70]}"


def t10_brim(L):
    L.kit("beaker250")
    L.open("naoh")
    L.fill(245)
    cap = L.js("__edu.vessels.beaker.capacityMl")
    L.fill(cap - 5)
    L.take("b:naoh")
    q = L.over()
    L.slide(q, 130)
    time.sleep(2)
    L.up()
    L.frames(20)
    v, e = L.vol(), L.log("pour")
    check(v <= cap + 1e-6 and v > cap - 0.01, f"{v} in a {cap} cm³ glass")
    check(len(e) == 1 and e[0].get("spiltMl", 0) > 1, f"the spill is not in the log: {e}")
    check(sum("ran over the brim" in s for s in L.said()) == 1, f"notes {L.said()}")
    return f"full at {v:.1f}; {e[0]['spiltMl']} cm³ recorded as spilt"


def t11_no_goggles(L):
    """Stage 1: with no goggles it pours, with a warning and one slip, and the bottle stays in the hand."""
    L.js("__edu.takeApparatus('beaker250')")
    L.frames(3)
    L.settle_cam()
    L.open("hcl")
    L.take("b:hcl")
    q = L.over()
    L.slide(q, 130)
    ok = L.poll(lambda: L.vol() > 3, 20)
    L.up()
    L.frames(10)
    check(ok, "it did not pour")
    a = L.vol()
    time.sleep(1.5)
    check(L.vol() == a, "it went on pouring after the release")
    h = [e for e in L.log("hazard") if e["hazard"] == "ppe"]
    check(len(h) == 1 and h[0]["slip"] and sorted(h[0]["missing"]) == ["coat", "gloves", "goggles"], str(h))
    check(L.js("()=>__edu.recorder.context().safetySlips") == 1, "not one slip")
    check(L.thing(), "the warning took the bottle out of the hand")
    return f"{a:.1f} cm³ poured, one warning, one slip"


def t12_not_heated_in_the_hand(L):
    L.kit("beaker250", "hotplate")
    L.fill(50)
    # The lab's own controls: on the hot plate, set to high.
    L.js("""()=>{document.querySelector('.place-row [data-place=hotplate]').click();const s=document.getElementById('hp-level');s.value='high';s.dispatchEvent(new Event('change',{bubbles:true}))}""")
    temp = lambda: L.js("__edu.vessels.beaker.tempC")
    need(L.poll(lambda: temp() > 27, 40), f"the hot plate does not heat it ({temp():.1f})")
    L.take("beaker")
    L.move(L.scr(-0.6, 0, 1.0), 6)
    a = temp()
    time.sleep(6)
    b = temp()
    check(L.thing() and b <= a + 0.05, f"went on heating in the hand: {a:.2f} to {b:.2f}")
    return f"heated to {a:.1f} °C on the plate, {b:.1f} °C after 6 s in the hand"


def t13_press_and_drag_bottle_stays_in_hand(L):
    L.kit("beaker250")
    L.open("naoh")
    L.down(L.find("b:naoh"))
    q = L.mouth("beaker")
    L.move(q, 12)
    need(L.poll(lambda: (L.reagent() or {}).get("target") == "beaker", 6), f"not over the beaker {L.reagent()}")
    L.up()
    L.frames(15)
    check(L.reagent() and L.vol() == 0, "it poured, or went back, on release")
    L.slide(q, 110)
    check(L.poll(lambda: L.vol() > 1, 10), "a press and slide did not pour")
    L.up()
    return "let go over the beaker: held there, ready to tip"


def t14_controls_put_it_back(L):
    L.kit("beaker250")
    home = L.pos()
    L.take("beaker")
    L.move(L.scr(-0.9, 0, 0.9), 6)
    L.js("document.getElementById('reset').click()")
    p = L.on_bench(home[1])
    check(dist(p, home) < 0.03 and L.thing() is None, f"at {G.f(p)}")
    return "put back before the control acts"


def t15_glass_by_keyboard(L):
    L.kit("beaker250")
    L.m.move(5, 5)
    k = L.page.keyboard
    L.js("document.activeElement?.blur()")
    for _ in range(14):
        k.press("ArrowRight")
        L.frames(2)
        if L.js("__lab.keyFocus === __lab.beaker || __lab.vesselStandingOn(__lab.keyFocus ?? __lab.root) === 'beaker'"):
            break
    k.press("Space")
    need(L.poll(L.thing, 5), "Space did not pick up")
    a = L.settled()
    for _ in range(5):
        k.press("ArrowLeft")
        L.frames(2)
    b = L.settled()
    check(b[0] < a[0] - 0.1, f"arrows did not move it: {G.f(a)} {G.f(b)}")
    k.press("Space")
    p = L.on_bench()
    return f"picked up, moved and set down at {G.f(p)} with keys only"


def t16_setting_off(L):
    L.kit("beaker250")
    L.click(L.find("beaker"))
    a = L.thing()
    L.click(L.find("b:naoh"))
    check(a is None and L.thing() is None, "a click picked something up")
    return "with the setting off a click only selects, as before"


# ------------------------------------------------------------- touch

def t17_touch_tap_and_set_down(L):
    L.kit("beaker250")
    p = L.find("beaker")
    L.tdown(1, p); L.tup(1)
    need(L.poll(L.thing, 6), "a tap did not pick up")
    check(".heldbar" in L.bars(), "no bar for a finger")
    a = L.settled()
    # A pinch moves the camera, not the glass.
    e = L.empty(room=120)
    L.tdown(1, e); L.tdown(2, dict(x=e["x"] + 50, y=e["y"])); L.tmove({1: dict(x=e["x"] - 30, y=e["y"]), 2: dict(x=e["x"] + 90, y=e["y"])}); L.tup(1); L.tup(2)
    L.settle_cam()
    check(L.thing() and dist(a, L.settled()) < G.POS_EPS, "the pinch moved or dropped the glass")
    L.js("document.querySelector('[data-hb=down]').click()")
    L.on_bench()
    check(not L.js("__t.broken()"), "broke")
    return "tap, pinch, set down"


def t18_touch_slider_pour(L):
    L.kit("beaker250", "conical")
    L.fill(150)
    p = L.find("beaker")
    L.tdown(1, p); L.tup(1)
    need(L.poll(L.thing, 6), "a tap did not pick up")
    L.js("(()=>{const s=document.querySelector('.heldbar select');s.value=[...s.options].find(o=>/flask/i.test(o.textContent)).value;s.dispatchEvent(new Event('change'))})()")
    need(L.poll(lambda: L.js("__lab.vesselDrag?.target") == "flask", 5), "not over the flask")
    L.settle_cam()
    r = L.poll(lambda: L.js("(()=>{const b=document.querySelector('.heldbar input').getBoundingClientRect();return b.width?{x:b.x,y:b.y+b.height/2,w:b.width}:null})()"), 5)
    L.tdown(1, dict(x=r["x"] + 8, y=r["y"]))
    L.tmove({1: dict(x=r["x"] + r["w"] * 0.95, y=r["y"])}, 12)
    ok = L.poll(lambda: L.vol("flask") > 2, 15)
    L.tup(1)
    L.frames(20)
    v = L.vol("flask")
    check(ok, "the slider did not pour")
    check(L.still(lambda: L.vol("flask")), "still pouring after the finger lifted")
    check(abs(L.vol() + v + L.js("__t.lost()") - 150) < ROUND, "volume lost")
    return f"{v:.1f} cm³, stopped with the finger"


def t19_touch_reagent_tap_still_doses(L):
    L.kit("beaker250")
    L.js("__edu.select('naoh')")
    p = L.find("beaker")
    L.tdown(1, p); L.tup(1)
    check(L.poll(lambda: L.vol() > 1, 20), "the tap did not add the reagent")
    check(L.thing() is None, "the tap picked the beaker up")
    return f"{L.vol():.1f} cm³ added"


def t20_from_the_inventory_into_the_hand(L):
    L.kit("beaker250")
    L.page.keyboard.press("i")
    b = L.poll(lambda: L.js("""(()=>{const e=[...document.querySelectorAll('#inventory [data-inv-act]')].find(x=>/select/.test(x.dataset.invAct)&&x.getClientRects().length);if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,t:e.textContent}})()"""), 8)
    need(b, "no reagent button in the inventory")
    L.m.click(b["x"], b["y"])
    check(L.poll(L.thing, 10), "the reagent did not come to the hand")
    L.frames(10)
    check(".contextbar" not in L.bars(), "the button bar is on screen")
    return f"{L.thing()} in the hand, no buttons"


def t21_burette_from_the_bottle_in_the_hand(L):
    L.kit("burette", "beaker250")
    tube = lambda: L.js("""(()=>{for(let y=60;y<innerHeight-60;y+=5)for(let x=60;x<innerWidth-60;x+=4){if(!__t.canvas(x,y))continue;const h=__lab.pick({clientX:x,clientY:y,x,y});const t=h&&__lab.targetOf(h);if(t?.kind==='buretteTube')return{x,y}}return null})()""")
    filled = lambda: L.js("__edu.instruments.buretteFilled")
    p = L.poll(tube, 10, 0.5)
    need(p, "no burette tube in view")
    L.take("b:naoh01")
    L.click(p)
    check(not filled(), "filled through the cap")
    L.page.keyboard.press("o")
    need(L.poll(lambda: L.js("__lab.isOpen('naoh01')"), 5), "not opened")
    L.frames(12)
    L.click(p)
    check(L.poll(filled, 20), "the burette was not filled")
    return "refused closed, filled open"


def t22_esc_and_space_put_a_bottle_back(L):
    L.kit("beaker250")
    home = L.pos("b:naoh")
    for key in ("Escape", "Space"):
        L.take("b:naoh")
        L.over()
        L.page.keyboard.press(key)
        check(L.poll(lambda: L.thing() is None and not L.js("!!__lab.reagent"), 6), f"{key} did not put it back")
        check(L.bottle_home("naoh", home), f"{key}: not in its place")
        L.move(L.scr(1.2, 0, 1.1))
    return "both put it back in its place"


TESTS = [v for k, v in sorted(globals().items()) if k[0] == "t" and k[1:3].isdigit()]


def main():
    fails, t0, errors = 0, time.time(), []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=G.ARGS)
        for n, fn in enumerate(TESTS, 1):
            if G.ONLY and n not in G.ONLY:
                continue
            t, lab = time.time(), None
            try:
                lab = Hands(browser, "touch" in fn.__name__, "off" if "off" in fn.__name__ else "on")
                status, detail = "PASS", fn(lab)
            except (Fail, Setup) as e:
                status, detail = "FAIL", str(e)
            except Exception as e:
                status, detail = "FAIL", "crashed: " + (str(e).splitlines() or [""])[0]
                traceback.print_exc()
            if lab:
                if status == "FAIL":
                    lab.page.screenshot(path=os.path.join(os.path.dirname(G.OUT), f"fail-holding-{n:02d}.png"))
                errors += [f"{n:02d}: {e}" for e in lab.errors]
                lab.close()
            fails += status == "FAIL"
            print(f"{status} {n:02d} {fn.__name__[4:]} — {detail} ({time.time() - t:.0f} s)", flush=True)
        browser.close()
    print("page errors:", errors or "none")
    print(f"{fails} failed in {time.time() - t0:.0f} s")
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
