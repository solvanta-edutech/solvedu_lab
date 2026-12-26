"""Safety gear that can be seen and put on: the station on the wall, the "Wearing" buttons and the Safety card.

    python3 tests/browser/ppe.py http://localhost:4173 [test numbers]
"""
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

from looks import ARGS

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://localhost:4173"
GEAR = ["coat", "goggles", "gloves"]
# The part of a piece's box that shows, in pixels, and a point where a tap reaches it.
SPOT = r"""k=>{const l=__lab,h=l.gear.hits.find(o=>o.userData.ppe===k),r=l.renderer.domElement.getBoundingClientRect(),g=h.geometry.parameters;
 let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const sx of[-.5,.5])for(const sy of[-.5,.5]){const p=l.camera.position.clone().set(sx*g.width,sy*g.height,0).applyMatrix4(h.matrixWorld).project(l.camera);
  const x=r.left+(p.x+1)/2*r.width,y=r.top+(1-p.y)/2*r.height;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
 let n=0,ok=0,sx=0,sy=0;for(let i=.5;i<12;i++)for(let j=.5;j<12;j++){const x=x0+(x1-x0)*i/12,y=y0+(y1-y0)*j/12;n++;
  if(document.elementFromPoint(x,y)===l.renderer.domElement&&l.pick({x,y})===h){ok++;sx+=x;sy+=y}}
 return{w:x1-x0,h:y1-y0,x0,y0,x1,y1,clear:ok/n,x:sx/ok,y:sy/ok}}"""


class Fail(Exception):
    pass


def check(ok, why):
    if not ok:
        raise Fail(why)


class Lab:
    def __init__(self, browser, w=1366, h=685, touch=False, **o):
        self.ctx = browser.new_context(viewport=dict(width=w, height=h), has_touch=touch, is_mobile=touch, **o)
        self.page = self.ctx.new_page()
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.goto(BASE + "/?debug&seed=1")
        self.page.wait_for_function("window.__lab && window.__edu && !document.querySelector('.boot:not(.done)')", timeout=90000)
        self.page.wait_for_timeout(3000)
        self.touch, self.w, self.h = touch, w, h

    def js(self, s, *a):
        return self.page.evaluate(s, *a)

    def poll(self, s, *a, timeout=20):
        end = time.time() + timeout
        while time.time() < end:
            v = self.js(s, *a)
            if v:
                return v
            time.sleep(0.15)
        return None

    def tap(self, k):
        p = self.js(SPOT, k)
        check(p["clear"] > 0, f"{k} cannot be reached: {p}")
        (self.page.touchscreen.tap if self.touch else self.page.mouse.click)(p["x"], p["y"])

    def agree(self, want):
        """The chips, the buttons and the wall all say the same (and the wall has finished moving)."""
        got = self.poll("""w=>{const s=q=>w.g.filter(k=>document.querySelector(q(k)).getAttribute('aria-pressed')==='true').join();
          const m=__lab.gear;const away=w.g.filter(k=>!m.pieces[k].visible).join();const want=w.want.join();
          const all=[s(k=>`#ppe [data-ppe=${k}]`),s(k=>`#wearing [data-wear=${k}]`),away];return all.every(a=>a===want)&&all}""", dict(g=GEAR, want=want))
        check(got, f"not all show {want}: " + str(self.js("()=>[...document.querySelectorAll('#ppe .chip,#wearing button')].map(b=>(b.dataset.ppe||b.dataset.wear)+b.getAttribute('aria-pressed'))")))

    def log(self, kind="ppe"):
        return self.js("k=>__edu.recorder.events.filter(e=>e.type===k).map(e=>k==='ppe'?{item:e.detail.item,on:e.detail.on}:e.detail)", kind)


def t01_seen_on_opening(b):
    out = []
    for w, h, touch in ((1366, 685, False), (1280, 720, False), (390, 844, True), (360, 640, True), (844, 390, True)):
        L = Lab(b, w, h, touch)
        for k in GEAR:
            p = L.js(SPOT, k)
            check(min(p["w"], p["h"]) >= 44, f"{k} is only {p['w']:.0f}x{p['h']:.0f} at {w}x{h}")
            # In a squarer window the coat's far sleeve touches the edge of the picture.
            check(p["clear"] > (0.7 if w == 1280 else 0.8), f"{k}: only {p['clear']:.0%} can be reached at {w}x{h}")
            check(p["x0"] > (-25 if w == 1280 else 0) and p["x1"] < w, f"{k} runs off the screen at {w}x{h}: {p}")
            box = L.js("k=>{const r=document.querySelector(`#wearing [data-wear=${k}]`).getBoundingClientRect();return[r.width,r.height,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')?.dataset.wear]}", k)
            check(box[0] >= 44 and box[1] >= 44 and box[2] == k, f"button {k}: {box} at {w}x{h}")
        out.append(f"{w}x{h} coat {L.js(SPOT, 'coat')['clear']:.0%}")
        check(not L.js("()=>document.querySelector('dialog[open]')||__edu.recorder.events.some(e=>e.type==='ppe')"), "something stood in the way")
        L.ctx.close()
    return ", ".join(out)


def t02_click_on_and_off(b):
    L = Lab(b)
    p = L.js(SPOT, "coat")
    L.page.mouse.move(p["x"], p["y"])
    check(L.poll("()=>/Put on lab coat/.test(document.querySelector('.ix-prompt').textContent)"), "no label")
    L.tap("coat")
    L.agree(["coat"])
    check(L.poll("()=>/Take off lab coat/.test(document.querySelector('.ix-prompt').textContent)"), "the label did not change")
    check("Still to put on: goggles and gloves" in L.js("()=>document.getElementById('toast').textContent"), "not said")
    L.tap("goggles")
    L.tap("gloves")
    L.agree(GEAR)
    L.tap("coat")
    L.agree(["goggles", "gloves"])
    log = L.log()
    check(log == [dict(item="coat", on=True), dict(item="goggles", on=True), dict(item="gloves", on=True), dict(item="coat", on=False)], f"log {log}")
    L.ctx.close()
    return "4 clicks, 4 log entries"


def t03_three_ways_one_state(b):
    L = Lab(b)
    # The way the other suites dress: all at once, true at once.
    now = L.js("()=>{document.querySelectorAll('#ppe .chip').forEach(x=>x.click());return [...document.querySelectorAll('#ppe .chip,#wearing button')].every(b=>b.getAttribute('aria-pressed')==='true')}")
    check(now, "the chips did not dress the learner at once")
    L.agree(GEAR)
    L.page.click("#wearing [data-wear=goggles]")
    L.agree(["coat", "gloves"])
    L.tap("goggles")
    L.agree(GEAR)
    L.js("()=>{const t=document.getElementById('task');t.value=[...t.options].map(o=>o.value).filter(Boolean)[0];t.dispatchEvent(new Event('change',{bubbles:true}))}")
    L.page.wait_for_timeout(1500)
    L.agree(GEAR)
    check(not L.errors, L.errors)
    L.ctx.close()
    return "chips, buttons and wall agree; a new practical keeps the gear"


def t04_stopped_shows_where(b):
    L = Lab(b)
    L.js("()=>{__lab.gear.motion.hint(['coat','goggles','gloves'],0,false);__edu.takeApparatus('beaker250');__edu.setActive('beaker')}")
    L.page.click("#wearing [data-wear=coat]")
    L.js("()=>{__edu.select('naoh');document.activeElement?.blur()}")
    L.page.keyboard.press("Enter")
    check(L.poll("()=>__edu.recorder.events.some(e=>e.type==='ppe-missing')"), "it was not stopped")
    lit = L.poll("()=>{const g=__lab.gear.glows,o=Object.keys(g).filter(k=>g[k].visible).sort().join();return o==='gloves,goggles'&&o}")
    check(lit, "what is missing does not glow: " + str(L.js("()=>Object.entries(__lab.gear.glows).map(([k,g])=>k+g.visible)")))
    check(L.js("()=>document.getElementById('panel').dataset.card") == "safety", "the Safety card did not open")
    for k in GEAR:
        check(L.js(SPOT, k)["clear"] > 0.8, f"the Safety card hides the {k}")
    check(L.js("()=>__edu.vessels.beaker.volumeMl") == 0 and len(L.log("ppe-missing")) == 1, "the rules changed")
    L.tap("goggles")
    L.tap("gloves")
    L.agree(GEAR)
    check(L.poll("()=>Object.values(__lab.gear.glows).every(g=>!g.visible)"), "it still glows")
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("Enter")
    check(L.poll("()=>__edu.vessels.beaker.volumeMl>0"), "dressed, and still stopped")
    L.ctx.close()
    return "missing goggles and gloves glow; dressed, it pours"


def t05_rests(b):
    L = Lab(b)
    L.page.click("#wearing [data-wear=coat]")
    L.page.wait_for_timeout(9000)
    a = L.js("()=>({...__lab.stage.counts})")
    L.page.wait_for_timeout(3000)
    c = L.js("()=>({...__lab.stage.counts})")
    drawn, skipped = c["drawn"] - a["drawn"], c["skipped"] - a["skipped"]
    check(skipped > drawn * 3, f"drawn {drawn}, skipped {skipped}")
    L.ctx.close()
    return f"idle: {drawn} drawn, {skipped} skipped"


def t06_walking(b):
    L = Lab(b)
    L.js("()=>{__lab.setMode('walk');const w=__lab.walker;w.x=-1.39;w.z=-4.6;w.yaw=0;w.pitch=-.35}")
    check(L.poll("()=>/Put on lab coat/.test(document.querySelector('.ix-prompt').textContent)"), "no prompt")
    L.page.keyboard.press("e")
    L.agree(["coat"])
    L.page.wait_for_timeout(500)
    L.page.keyboard.press("e")
    L.agree([])
    L.ctx.close()
    return "E puts it on and takes it off"


def t07_keys_and_full_hands(b):
    L = Lab(b)
    L.page.mouse.move(700, 5)
    L.js("()=>document.activeElement?.blur()")
    L.page.keyboard.press("ArrowLeft")
    check(L.poll("()=>/Put on/.test(document.querySelector('.ix-prompt').textContent)"), "the arrow keys do not reach the gear")
    L.page.keyboard.press("Space")
    check(L.poll("()=>__edu.recorder.events.some(e=>e.type==='ppe'&&e.detail.on)"), "Space did not put it on")
    L.js("()=>{__edu.takeApparatus('beaker250')}")
    L.page.wait_for_timeout(1500)
    L.js("()=>__lab.pickUpVessel('beaker')")
    check(L.poll("()=>!!__lab.hand.thing"), "nothing held")
    L.page.wait_for_timeout(1000)
    was = len(L.log())
    L.tap("coat")
    check(L.poll("n=>__edu.recorder.events.filter(e=>e.type==='ppe').length===n+1", was), "not with a beaker in the hand")
    check(L.js("()=>!!__lab.hand.thing"), "the beaker was let go")
    L.ctx.close()
    return "arrows and Space; and with a beaker in the hand"


def t08_phone_turns_to_the_bench(b):
    L = Lab(b, 390, 844, True)
    for k in GEAR:
        L.tap(k)
        L.page.wait_for_timeout(900)
    L.agree(GEAR)
    at = L.poll("()=>!__lab.camTween&&Math.abs(__lab.camera.position.x)<.02&&Math.abs(__lab.controls.target.x)<.02")
    check(at, "the view did not go on to the bench")
    L.ctx.close()
    L = Lab(b, 390, 844, True)
    L.js("()=>{__lab.camera.position.x+=.1}")  # the learner has turned the view
    L.page.wait_for_timeout(300)
    x = L.js("()=>__lab.camera.position.x")
    L.js("()=>document.querySelectorAll('#ppe .chip').forEach(x=>x.click())")
    L.page.wait_for_timeout(1500)
    check(abs(L.js("()=>__lab.camera.position.x") - x) < 0.03, "a view the learner chose was taken away")
    L.ctx.close()
    return "dressed: on to the bench; a chosen view is left alone"


def t09_less_movement(b):
    L = Lab(b, reduced_motion="reduce")
    p = L.js("()=>{document.querySelector('#wearing [data-wear=coat]').click();return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r([__lab.gear.pieces.coat.visible,__lab.gear.pieces.goggles.position.y]))))}")
    check(p[0] is False, "it still flies")
    L.js("()=>__lab.gear.motion.hint(['goggles'],5,true)")
    ys = {L.js("()=>new Promise(r=>requestAnimationFrame(()=>r(__lab.gear.pieces.goggles.position.y)))") for _ in range(12)}
    check(len(ys) == 1 and L.js("()=>__lab.gear.glows.goggles.visible"), f"it moves, or does not glow: {ys}")
    L.ctx.close()
    return "no flight and no bob, a steady glow"


def main():
    only = {int(a) for a in sys.argv[2:]}
    bad = 0
    tests = sorted((n, f) for n, f in globals().items() if n.startswith("t0"))
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
        for name, f in tests:
            if only and int(name[1:3]) not in only:
                continue
            try:
                print(f"PASS {name}: {f(b)}", flush=True)
            except Exception as e:
                bad += 1
                print(f"FAIL {name}: {e if isinstance(e, Fail) else traceback.format_exc()}", flush=True)
                for c in b.contexts:
                    c.close()
        b.close()
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
