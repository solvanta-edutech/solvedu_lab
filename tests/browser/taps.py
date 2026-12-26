"""The water taps: opened and closed by mouse, touch and keys, with empty hands and full ones.

    python3 tests/browser/taps.py http://localhost:4173 [test numbers]

Set EDULABS_SHOTS=dir to keep pictures.
"""
import os
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

import gestures as G
import holding as H
from gestures import Fail, Setup, check, need

SHOTS = os.environ.get("EDULABS_SHOTS")
# Pixels where a press works the tap: how wide and high they reach, and one well inside.
AREA = """held => { const L = __lab, c = L.renderer.domElement.getBoundingClientRect(), pts = [], d = held && L.vesselDrag?.obj;
  for (let y = c.top + 4; y < c.bottom; y += 5) for (let x = 4; x < innerWidth; x += 5) if (document.elementFromPoint(x, y)?.tagName === 'CANVAS' && L.waterTapUnder({ x, y }, d)) pts.push([x, y]);
  if (!pts.length) return null;
  const near = (p) => pts.filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 18).length;
  const best = pts.reduce((a, b) => (near(b) > near(a) ? b : a)), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x: best[0], y: best[1], w: Math.max(...xs) - Math.min(...xs) + 5, h: Math.max(...ys) - Math.min(...ys) + 5 }; }"""


class Sink(H.Hands):
    def __init__(self, browser, touch=False):
        super().__init__(browser, touch)
        # A toast goes after a few seconds, which can be a few frames here: keep what they said.
        self.js("()=>{window.__said=[];const e=document.getElementById('toast');new MutationObserver(()=>e.hidden||__said.push(e.textContent)).observe(e,{childList:true,attributes:true,characterData:true,subtree:true})}")

    def told(self, words, secs=6):
        """Was this said since the last time of asking?"""
        ok = self.poll(lambda: self.js("w=>__said.some(s=>s.includes(w))", words), secs)
        if ok:
            self.js("()=>{__said.length=0}")
        return ok

    def rest(self):
        """Frames drawn and left out in 4 s, once the picture has settled."""
        self.js("()=>{delete window.__sk}")
        self.poll(lambda: self.js("(()=>{const c=__lab.stage.counts.skipped,d=c-(window.__sk??c);window.__sk=c;return d>15})()"), 25, 1)
        a = self.js("({...__lab.stage.counts})")
        time.sleep(4)
        b = self.js("({...__lab.stage.counts})")
        return b["drawn"] - a["drawn"], b["skipped"] - a["skipped"]

    def on(self, i="wall"):
        return self.js("i=>__lab.waterTaps.isOpen(i)", i)

    def drawn(self):
        return self.js("__lab.waterTaps.group.children.filter(o=>o.visible&&o.material?.name==='tap-water').length")

    def prompt(self):
        return self.js("(()=>{const e=document.querySelector('.ix-prompt');return e.hidden?'':e.innerText.replace(/\\s+/g,' ')})()")

    def area(self, held=False):
        a = self.poll(lambda: self.js(AREA, held), 20, 0.5)
        need(a, "the tap cannot be reached")
        return a

    def shot(self, name):
        if SHOTS:
            self.page.screenshot(path=f"{SHOTS}/{name}.png")

    def bench(self, ws):
        self.js("w=>__lab.goToWorkstation(w)", ws)
        need(self.poll(lambda: self.js("w=>__lab.benches.active===w&&__lab.mode==='bench'&&!__lab.camTween", ws), 90), f"did not reach {ws}")
        self.settle_cam()

    def look_at_sink(self):
        """Orbit view with the tap of this bench in the middle."""
        self.js("""()=>{const l=__lab,s=l.waterTaps.hit(l.sinkTap),t=s.position,f=l.benches.activeDef.yaw?-1:1;l.camTween=null;l.controls.enableDamping=false;l.controls.minDistance=.01;
          l.camera.position.set(t.x+.25*Math.sign(-t.x||1),t.y+.62,t.z+f*1.15);l.controls.target.set(t.x,t.y+.05,t.z);l.controls.update()}""")
        self.settle_cam()


def t01_mouse(L):
    a = L.area()
    check(min(a["w"], a["h"]) >= 44, f"too small to hit: {a}")
    L.move(a)
    check(L.poll(lambda: "Turn on the tap" in L.prompt(), 5), f"prompt: {L.prompt()}")
    L.shot("mouse-before")
    L.m.click(a["x"], a["y"])
    check(L.poll(lambda: L.on() and L.drawn() == 1, 5), "a click did not start the water")
    check(L.poll(lambda: "Turn off the tap" in L.prompt(), 5), f"prompt after opening: {L.prompt()}")
    time.sleep(1.5)
    L.shot("mouse-on")
    L.m.click(a["x"], a["y"])
    check(L.poll(lambda: not L.on(), 5), "a second click did not close it")
    check(L.poll(lambda: L.drawn() == 0, 10), "water is still drawn after closing")
    check(len(L.log("tap-open")) == len(L.log("tap-close")) == 1, "not logged once each")
    return f"on and off, {a['w']} by {a['h']} px to hit"


def t02_rests(L):
    c = lambda: L.js("({...__lab.stage.counts})")
    L.js("()=>__lab.turnWaterTap('wall')")
    time.sleep(3)
    a = c(); time.sleep(3); b = c()
    check(b["drawn"] - a["drawn"] > 5, f"running water is not redrawn: {a} {b}")
    L.js("()=>{const l=__lab;l.setMode('walk');l.walker.x=0;l.walker.z=-4;l.walker.yaw=Math.PI}")
    away = L.rest()
    check(away[0] <= 6 and away[1] > 10, f"out of sight it still costs drawing: {away}")
    check(L.on(), "it was closed for the learner")
    L.js("()=>{__lab.turnWaterTap('wall');__lab.walker.yaw=0}")
    done = L.rest()
    check(done[0] <= 6 and done[1] > 10, f"no rest after closing: {done}")
    return f"frames drawn and left out in 4 s: {away} behind the learner, {done} after closing"


def t03_walking_every_tap(L):
    L.js("()=>__lab.setMode('walk')")
    out = []
    for i in L.js("__lab.waterTaps.ids"):
        ok = L.js("""i=>{const l=__lab,w=l.walker,at=l.waterTaps.hit(i).getWorldPosition(l.camera.position.clone());w.cancelGlide();
          for(const s of l.waterTaps.stands(i)){w.x=s.x;w.z=s.z;if(!w.glideTo(s.x,s.z))continue;w.cancelGlide();
            w.yaw=Math.atan2(s.x-at.x,s.z-at.z);w.pitch=Math.atan2(at.y-1.6,Math.hypot(at.x-s.x,at.z-s.z));return true}return false}""", i)
        need(ok, f"nowhere to stand at {i}")
        check(L.poll(lambda: "Turn on the tap" in L.prompt(), 12), f"{i}: prompt {L.prompt()}")
        L.page.keyboard.press("e")
        check(L.poll(lambda: L.on(i), 5), f"E did not open {i}")
        check(L.poll(lambda: "Turn off the tap" in L.prompt(), 8), f"{i}: prompt {L.prompt()}")
        time.sleep(1)
        L.shot(f"walk-{i}")
        out.append(i)
    check(L.drawn() == 6, "not every tap has its own water")
    L.page.keyboard.press("e")
    check(L.poll(lambda: not L.on(out[-1]), 5) and all(L.on(i) for i in out[:-1]), "closing one changed another")
    return ", ".join(out)


def t04_keys_at_the_bench(L):
    L.js("()=>document.activeElement?.blur()")
    for _ in range(40):
        L.page.keyboard.press("ArrowRight")
        L.frames(2)
        if "the tap" in L.prompt():
            break
    check("Turn on the tap" in L.prompt(), f"the arrows never reach it: {L.prompt()}")
    L.page.keyboard.press("Space")
    check(L.poll(L.on, 5), "Space did not open it")
    L.frames(4)
    check("Turn off the tap" in L.prompt(), L.prompt())
    L.page.keyboard.press("e")
    check(L.poll(lambda: not L.on(), 5), "E did not close it")
    return "arrows, Space, E"


def t05_with_a_glass_in_hand(L):
    L.kit("beaker250")
    L.js("()=>{const w=[...__lab.itemInfo.values()].find(i=>i.id==='hcl01');__edu.bridge.addMeasured('beaker',w,60)}")
    v = L.vol()
    need(v > 50, f"not filled: {v}")
    L.take("beaker")
    a = L.area(True)
    L.move(a, 10)
    L.frames(4)
    check(L.poll(lambda: "Turn on the tap" in L.prompt(), 5), f"prompt: {L.prompt()}")
    for want in (True, False):
        L.m.click(a["x"], a["y"])
        check(L.poll(lambda: L.on() == want, 5), f"with a glass in the hand the tap did not go {'on' if want else 'off'}")
        check(L.thing() and L.still(L.vol) and L.vol() == v, f"the glass was put down or poured: {L.thing()} {L.vol()}")
    # Emptied with the tap closed: a tip. The verdict and the log are what they always were.
    q = L.js("__lab.targetScreen('sink')")
    # (the tap stands behind the bowl: come at it from the front)
    q = dict(x=q["x"] - 4, y=q["y"] + 30)
    L.move(q, 8)
    L.frames(4)
    need(L.js("__lab.vesselDrag?.target") == "sink", "not over the sink")
    check("Tap" not in L.prompt() and "Turn on the tap" in L.prompt(), f"over the sink the tap is not offered: {L.prompt()}")
    slips = L.js("__edu.recorder.context().safetySlips")
    L.slide(q, 60)
    L.poll(lambda: L.vol() < v - 20, 25)
    L.up()
    L.frames(20)
    check(L.told("Now turn on the tap"), "no tip")
    d = L.log("dispose")
    check(len(d) == 1 and d[0]["ok"] and d[0]["reasons"] == "sink-dilute", f"verdict: {d}")
    w = L.vol()
    need(w > 1, "all of it went at once")
    L.page.keyboard.press("e")
    check(L.poll(L.on, 5), "E did not open the tap with the glass over the sink")
    check(L.told("Good. Let the water run"), "no good word")
    time.sleep(2)
    L.shot("held-running")
    check(L.vol() == w and L.thing(), "running water changed what is in the glass")
    L.slide(q, 140)
    L.poll(lambda: L.vol() < w - 1, 25)
    L.up()
    L.frames(20)
    check(L.told("Good: the running water"), "no good word with the water on")
    check(L.js("__edu.recorder.context().safetySlips") == slips, "advice cost a safety slip")
    check(L.js("__edu.replayDifferences()") == [], "a session with taps does not play back")
    return f"{v:.0f} cm³ held steady; tip, good word, same verdict"


def t06_touch(L):
    L.kit("beaker250")
    L.bench("bench-island-2a")
    L.look_at_sink()
    a = L.area()
    check(min(a["w"], a["h"]) >= 44, f"too small for a finger: {a}")
    L.tdown(1, a); L.tup(1)
    check(L.poll(lambda: L.on("island-2"), 5), "a tap of the finger did not open it")
    check(L.poll(lambda: "Turn off the tap" in L.prompt(), 5), f"prompt: {L.prompt()}")
    time.sleep(1.5)
    L.shot("touch-on")
    # A glass in the hand: the tap is still a tap, and the bowl still empties the glass.
    L.js("()=>{const w=[...__lab.itemInfo.values()].find(i=>i.id==='water');__edu.bridge.addMeasured('beaker',w,80);__lab.pickUpVessel('beaker')}")
    need(L.thing(), "not in the hand")
    L.frames(20)
    L.look_at_sink()
    a = L.area()
    L.tdown(1, a); L.tup(1)
    check(L.poll(lambda: not L.on("island-2"), 5), "with a glass in the hand it did not close")
    check(L.thing() and L.js("__lab.vesselDrag.target") is None and L.vol() == 80, "the glass was put down, moved or poured")
    b = L.js("(()=>{const l=__lab,s=l.waterTaps.taps.get('island-2').spec.land.clone();s.y=0.9;s.z+=.05;s.project(l.camera);const r=l.renderer.domElement.getBoundingClientRect();return{x:r.left+(s.x+1)/2*r.width,y:r.top+(1-s.y)/2*r.height}})()")
    need(L.js("p=>__t.canvas(p.x,p.y)", b), "the bowl is covered")
    L.tdown(1, b); L.tup(1)
    check(L.poll(lambda: L.js("__lab.vesselDrag?.target") == "sink", 5), "a tap on the bowl no longer holds the glass over the sink")
    check(not L.on("island-2"), "a tap on the bowl turned the water on")
    # Now the glass hangs in front of the tap, which must still work.
    L.frames(20)
    c = L.area(True)
    check(min(c["w"], c["h"]) >= 44, f"hidden by the glass over the sink: {c}")
    L.tdown(1, c); L.tup(1)
    check(L.poll(lambda: L.on("island-2"), 5) and L.thing() and L.vol() == 80, "over the sink, the tap did not open or the glass did not stay")
    return f"{a['w']} by {a['h']} px for a finger"


def t07_reminder_once(L):
    L.js("()=>__lab.turnWaterTap('wall')")
    L.js("()=>{for(let i=0;i<1100;i++)__edu.session.tick()}")
    time.sleep(1)
    check(not L.told("still running", 0.5), "reminded too soon")
    L.js("()=>{for(let i=0;i<160;i++)__edu.session.tick()}")
    check(L.told("wall bench is still running"), "no reminder")
    L.js("()=>{for(let i=0;i<3000;i++)__edu.session.tick()}")
    check(not L.told("still running", 2) and L.on(), "reminded twice, or closed")
    return "once, after a minute"


TESTS = [v for k, v in sorted(globals().items()) if k[0] == "t" and k[1:3].isdigit()]


def main():
    fails, errors = 0, []
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=G.ARGS)
        for n, fn in enumerate(TESTS, 1):
            if G.ONLY and n not in G.ONLY:
                continue
            t, lab = time.time(), None
            try:
                lab = Sink(browser, touch=fn is t06_touch)
                status, detail = "PASS", fn(lab)
            except (Fail, Setup) as e:
                status, detail = "FAIL", str(e)
            except Exception as e:
                status, detail = "FAIL", "crashed: " + str(e)[:300]
                traceback.print_exc()
            if lab:
                if status == "FAIL":
                    lab.shot(f"fail-{n:02d}")
                errors += [f"{n:02d}: {e}" for e in lab.errors]
                lab.close()
            fails += status == "FAIL"
            print(f"{status} {n:02d} {fn.__name__[4:]} — {detail} ({time.time() - t:.0f} s)", flush=True)
        browser.close()
    print("page errors:", errors or "none")
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
