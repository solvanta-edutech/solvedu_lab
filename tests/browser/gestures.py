#!/usr/bin/env python3
"""Pointer-gesture tests for the chemistry lab, driven with real mouse / CDP touch input.

  python3 gestures.py [base-url] [test numbers...]     e.g.  gestures.py http://localhost:4173 2 10 14

Prints PASS|FAIL|SKIP per test, writes gestures-<port>.json beside this file; exit code 1 if any FAIL.
Each test gets a fresh page. A failed *precondition* is reported as "SETUP:" so it is never mistaken
for a failed expectation.
"""
import json, math, os, sys, time, traceback
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173").rstrip("/")
ONLY = {int(a) for a in sys.argv[2:]}
PORT = urlparse(BASE).port or 80
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"gestures-{PORT}.json")
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
CAM_EPS = 1e-3  # world units (metres): the camera must not visibly move
POS_EPS = 0.02  # bench units

JS = r"""
(() => {
  const L = window.__lab, E = window.__edu, V = () => L.camera.position.clone();
  const objs = () => { const o = { beaker: L.beaker, hotplate: L.hotplate }; for (const [k, g] of L.bottles) if (g.visible) o['b:' + k] = g; return o; };
  const T = window.__t = {
    root(o) { o.updateWorldMatrix(true, false); const v = V().setFromMatrixPosition(o.matrixWorld); return L.root.worldToLocal(v).toArray(); },
    pos(n) { return T.root(objs()[n]); },
    all() { return Object.fromEntries(Object.entries(objs()).map(([k, o]) => [k, T.root(o)])); },
    cam() { return { p: L.camera.position.toArray(), t: L.controls.target.toArray(), d: L.camera.position.distanceTo(L.controls.target) }; },
    tiltOf(n) { const o = objs()[n]; o.updateWorldMatrix(true, false); const m = o.matrixWorld.elements; return Math.acos(Math.max(-1, Math.min(1, m[5] / Math.hypot(m[4], m[5], m[6])))); },
    scr(x, y, z) { return L.rootScreen(V().set(x, y, z)); },
    canvas(x, y) { const e = document.elementFromPoint(x, y); return !!e && e.tagName === 'CANVAS'; },
    // Uncovered with a margin: a touch just beside a button is given to the button.
    clear(x, y) { return [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10]].every(([a, b]) => T.canvas(x + a, y + b)); },
    what(x, y) {
      const hit = L.pick({ clientX: x, clientY: y, x, y });
      if (!hit) return 'empty';
      const byObj = new Map(Object.entries(objs()).map(([k, o]) => [o, k]));
      for (let o = hit; o; o = o.parent) {
        if (byObj.has(o)) return byObj.get(o);
        const u = o.userData;
        if (u.splints) return 'splints'; if (u.marker) return 'marker'; if (u.buretteTap) return 'tap'; if (u.isFlask) return 'flask';
      }
      return 'other';
    },
    // Pixel that hits `n`, is uncovered canvas, and is the most interior one found (all 4 neighbours hit too when possible).
    find(n, box, step) {
      const [x0, y0, x1, y1] = box, pts = [];
      for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) if (T.clear(x, y) && T.what(x, y) === n) pts.push([x, y]);
      if (!pts.length) return null;
      const near = (p, r) => pts.filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= r).length;
      pts.sort((a, b) => near(b, step * 3.1) - near(a, step * 3.1));
      return { x: pts[0][0], y: pts[0][1] };
    },
    empties(margin, step) {
      const out = [];
      for (let y = 60; y < innerHeight - 10; y += step) for (let x = 20; x < innerWidth - 10; x += step)
        if ([[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([a, b]) => T.canvas(x + a, y + b) && T.what(x + a, y + b) === 'empty')) out.push({ x, y });
      return out;
    },
    // What is held, by the drag fields alone; tolerates null and {moved:false}; a vessel on its way down is not held.
    held() {
      const h = [];
      for (const k of ['vesselDrag', 'bottleDrag', 'kitDrag', 'splintDrag', 'markerDrag']) { const d = L[k]; if (d && d.moved !== false && !d.releasing && !d.done) h.push(k); }
      return h;
    },
    vol(n) { return E.vessels[n].volumeMl; },
    lost() { let s = 0; for (const v of Object.values(E.vessels)) for (const o of v.observations) if (o.type === 'splash' || o.type === 'overflow') s += Number(o.params?.lostMl ?? 0); return s; },
    broken() { return [...E.broken]; },
    walk() { const w = L.walker; return { x: w.x, z: w.z, yaw: w.yaw, pitch: w.pitch, sx: w.stick.x, sy: w.stick.y, gliding: w.gliding, mode: L.mode }; },
  };
})()
"""


class Fail(Exception):
    pass


class Setup(Exception):
    pass


def check(ok, msg):
    if not ok:
        raise Fail(msg)


def need(ok, msg):
    if not ok:
        raise Setup("SETUP: " + msg)


def dist(a, b):
    return math.dist(a, b)


def f(v):
    return "(" + ", ".join(f"{x:.2f}" for x in v) + ")" if isinstance(v, (list, tuple)) else f"{v:.3f}"


class Lab:
    def __init__(self, browser, touch=False, keep="off"):
        """keep: the "keep holding" setting. These tests are about press-and-drag, so it is off here; holding.py has it on."""
        self.touch = touch
        opts = dict(viewport=dict(width=844, height=390), has_touch=True, is_mobile=True) if touch else dict(viewport=dict(width=1000, height=640))
        self.ctx = browser.new_context(**opts)
        self.ctx.add_init_script(f"try {{ localStorage.setItem('edulabs-keep', '{keep}') }} catch {{}}")
        self.page = self.ctx.new_page()
        self.page.set_default_timeout(120000)
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.goto(BASE + "/?debug")
        self.page.wait_for_function("window.__lab && window.__edu")
        time.sleep(3)
        self.js(JS)
        self.w, self.h = opts["viewport"]["width"], opts["viewport"]["height"]
        self.fingers = {}
        self.cdp = self.ctx.new_cdp_session(self.page) if touch else None

    def js(self, src, *a):
        return self.page.evaluate(src, *a)

    def close(self):
        self.ctx.close()

    # ---- state
    def pos(self, n="beaker"):
        return self.js("n=>__t.pos(n)", n)

    def cam(self):
        return self.js("__t.cam()")

    def held(self):
        return self.js("__t.held()")

    def vol(self, n="beaker"):
        return self.js("n=>__t.vol(n)", n)

    def poll(self, fn, timeout=15, every=0.12):
        end = time.time() + timeout
        while True:
            v = fn()
            if v or time.time() > end:
                return v
            time.sleep(every)

    def frames(self, n=2):
        self.js("n=>new Promise(r=>{const f=()=>n--<=0?r():requestAnimationFrame(f);f()})", n)

    def settle(self, fn, eps=1e-4, timeout=20):
        """Wait until fn() (a list of numbers) is the same over several rendered frames."""
        end, prev, same = time.time() + timeout, fn(), 0
        while time.time() < end:
            self.frames(2)
            cur = fn()
            same = same + 1 if dist(prev, cur) < eps else 0
            prev = cur
            if same >= 2:
                break
        return prev

    def settle_cam(self):
        self.settle(lambda: (lambda c: c["p"] + c["t"])(self.cam()), 1e-6)
        return self.cam()

    def cam_same(self, c0, when):
        c = self.cam()
        d = max(dist(c0["p"], c["p"]), dist(c0["t"], c["t"]))
        check(d < CAM_EPS, f"camera moved {d:.3f} m {when}")

    def kit(self, *ids):
        self.js("document.querySelectorAll('#ppe .chip').forEach(x=>x.click())")
        for i in ids:
            self.js("i=>__edu.takeApparatus(i)", i)
        self.frames(3)
        self.settle_cam()

    def find(self, n, around=None, r=110, step=6):
        """A pixel of object n that real input can reach (waits for toasts covering it to go)."""
        if around is None and (n == "beaker" or n == "hotplate" or n.startswith("b:")):
            p = self.pos(n)
            around = self.scr(p[0], p[1] + 0.3, p[2])
        if around:
            box = [max(4, int(around["x"] - r)), max(4, int(around["y"] - r)), min(self.w - 4, int(around["x"] + r)), min(self.h - 4, int(around["y"] + r))]
        else:
            box = [4, 50, self.w - 4, self.h - 4]
        pt = self.poll(lambda: self.js("([n,b,s])=>__t.find(n,b,s)", [n, box, step]), 25, 0.5)
        need(pt, f"no reachable pixel for {n}")
        return pt

    def empty(self, room=0, margin=14, far_from=None, side=None):
        """Empty uncovered canvas point, preferring the middle of the view, optionally far from a point."""
        pts = self.poll(lambda: self.js("([m,s])=>__t.empties(m,s)", [margin, 26]), 25, 0.5)
        need(pts, "no empty canvas point")
        pts = [p for p in pts if room <= p["x"] <= self.w - room] or pts
        if side:
            pts = [p for p in pts if side(p)] or pts
        if far_from:
            return max(pts, key=lambda p: math.hypot(p["x"] - far_from["x"], p["y"] - far_from["y"]))
        return min(pts, key=lambda p: math.hypot(p["x"] - self.w / 2, p["y"] - self.h / 2))

    def scr(self, x, y, z):
        return self.js("([x,y,z])=>__t.scr(x,y,z)", [x, y, z])

    def mouth(self, v):
        return self.js("v=>__lab.vesselScreen(v)", v)

    # ---- mouse
    def down(self, p):
        self.page.mouse.move(p["x"], p["y"])
        self.page.mouse.down()

    def move(self, p, steps=6):
        self.page.mouse.move(p["x"], p["y"], steps=steps)

    def up(self):
        self.page.mouse.up()

    # ---- touch
    def _send(self, kind):
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [dict(x=x, y=y, id=i, radiusX=1, radiusY=1, force=1) for i, (x, y) in self.fingers.items()]})

    def tdown(self, i, p):
        self.fingers[i] = (p["x"], p["y"])
        self._send("touchStart")

    def tmove(self, to, steps=6):
        """to = {finger: point}; the listed fingers move together, the others rest."""
        a = {i: self.fingers[i] for i in to}
        for s in range(1, steps + 1):
            for i, p in to.items():
                self.fingers[i] = (a[i][0] + (p["x"] - a[i][0]) * s / steps, a[i][1] + (p["y"] - a[i][1]) * s / steps)
            self._send("touchMove")

    def tup(self, i):
        # CDP lifts the points listed in touchEnd; the fingers left out stay down.
        x, y = self.fingers.pop(i)
        self.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": [dict(x=x, y=y, id=i, radiusX=1, radiusY=1, force=1)]})

    def tcancel(self):
        self.fingers = {}
        self._send("touchCancel")

    # ---- shared pieces
    def wait_held(self, k, timeout=8):
        need(self.poll(lambda: k in self.held(), timeout), f"{k} did not start (held={self.held()})")

    def settled(self, n="beaker"):
        return self.settle(lambda: self.pos(n), 2e-3)

    def on_bench(self, home_y=0.0):
        """Beaker released, at rest at bench height; returns its position or fails."""
        ok = self.poll(lambda: not self.held() and abs(self.pos()[1] - home_y) < 0.03, 10)
        p = self.settled()
        check(not self.held(), f"still held after release: {self.held()}")
        check(ok and abs(p[1] - home_y) < 0.03, f"beaker floating at {f(p)}")
        return p

    def bottle_home(self, b, home):
        """In its own place; a selected bottle stands 0.12 units proud of the shelf."""
        p = self.pos("b:" + b)
        return dist(p[::2], home[::2]) < 0.02 and -0.02 < p[1] - home[1] < 0.2

    def pour_bottle(self, bottle, min_ml=1):
        v0 = self.vol()
        self.down(self.find("b:" + bottle))
        m = self.mouth("beaker")
        self.move(m)
        self.wait_held("bottleDrag")
        self.frames(2)
        near = dist(self.pos("b:" + bottle)[::2], self.pos()[::2])
        self.up()
        ok = self.poll(lambda: self.vol() > v0 + min_ml, 20)
        self.settle(lambda: [self.vol()], 1e-6)
        self.settle(lambda: self.pos("b:" + bottle), 1e-3)
        return bool(ok), near, self.vol() - v0

    def hold_beaker_touch(self):
        """Finger 1 lifts the beaker and carries it ~60 px; returns (finger point, beaker position, home, camera)."""
        home, c0 = self.pos(), self.cam()
        p = self.find("beaker")
        self.tdown(1, p)
        q = dict(x=p["x"] + 60, y=p["y"] + 10)
        self.tmove({1: q})
        self.wait_held("vesselDrag")
        at = self.settled()
        need(dist(at, home) > 0.2 and at[1] > home[1] + 0.2, f"beaker not lifted by finger 1: {f(at)}")
        return q, at, home, c0

    def after_second_finger(self, at, c0, when):
        check("vesselDrag" in self.held(), f"beaker let go of {when}")
        now = self.settled()
        check(dist(now, at) < POS_EPS, f"beaker moved {dist(now, at):.2f} units {when}: {f(at)} -> {f(now)}")
        self.cam_same(c0, when)


# ---------------------------------------------------------------- tests

def t01_empty_drag_orbits(L):
    L.kit("beaker250", "hotplate")
    a, c0 = L.js("__t.all()"), L.cam()
    p = L.empty(room=200)
    L.down(p); L.move(dict(x=p["x"] + 130, y=p["y"] + 20)); L.up()
    c = L.settle_cam()
    check(dist(c0["p"], c["p"]) > 0.05, "camera did not orbit")
    b = L.js("__t.all()")
    moved = [k for k in a if dist(a[k], b[k]) > 1e-4]
    check(not moved, f"objects moved: {moved}")
    return f"camera moved {dist(c0['p'], c['p']):.2f} m, {len(a)} objects still"


def t02_beaker_drag(L):
    L.kit("beaker250")
    home, c0 = L.pos(), L.cam()
    L.down(L.find("beaker"))
    goal = L.scr(-1.0, 0, 0.8)
    s = L.page.mouse
    top = 0
    p0 = L.find("beaker")
    for k in range(1, 7):
        s.move(p0["x"] + (goal["x"] - p0["x"]) * k / 6, p0["y"] + (goal["y"] - p0["y"]) * k / 6)
        L.frames(1)
        L.cam_same(c0, "while carrying the beaker")
        top = max(top, L.pos()[1])
    check(L.held() == ["vesselDrag"], f"held={L.held()}")
    top = max(top, L.settled()[1])
    check(top > home[1] + 0.2, f"beaker not lifted (top y {top:.2f})")
    L.up()
    p = L.on_bench(home[1])
    check(dist(p, home) > 0.4, f"beaker went back home {f(p)}")
    time.sleep(1.5)
    check(dist(L.pos(), p) < 1e-3, "beaker did not stay where it was put")
    L.cam_same(c0, "after release")
    L.move(dict(x=700, y=300)); L.settle_cam(); L.cam_same(c0, "after a later mouse move (button up)")
    return f"{f(home)} -> {f(p)}, lifted to {top:.2f}"


def t03_bottle_pour(L):
    L.kit("beaker250")
    c0, h = L.cam(), L.pos("b:hcl")
    ok, near, ml = L.pour_bottle("hcl")
    check(ok, f"no liquid poured (bottle was {near:.2f} from the beaker)")
    L.cam_same(c0, "during the pour")
    check(L.poll(lambda: L.bottle_home("hcl", h), 10), f"bottle did not go back to the shelf: {f(h)} -> {f(L.pos('b:hcl'))}")
    return f"+{ml:.1f} mL"


def t04_hotplate_slide(L):
    L.kit("beaker250", "hotplate")
    a, c0 = L.pos("hotplate"), L.cam()
    p = L.find("hotplate")
    L.down(p); L.move(L.scr(-1.2, 0, 0.85))
    L.wait_held("kitDrag")
    L.frames(2)
    mid = L.pos("hotplate")
    check(dist(mid, a) > 0.2, f"did not follow the pointer {f(mid)}")
    L.cam_same(c0, "while sliding")
    L.up()
    b = L.settled("hotplate")
    check(not L.held(), f"still held {L.held()}")
    check(dist(b, a) > 0.2 and abs(b[1] - a[1]) < 0.01, f"did not stay where it was put {f(b)}")
    L.cam_same(c0, "after release")
    return f"{f(a)} -> {f(b)}"


def t05_marker_and_splint(L):
    L.kit("beaker250")
    c0 = L.cam()
    L.down(L.find("marker", L.scr(0.48, 0.05, 1.65), 60, 3))
    m = L.mouth("beaker")
    L.move(dict(x=m["x"], y=m["y"] + 50))
    L.wait_held("markerDrag")
    L.cam_same(c0, "while carrying the marker")
    L.up()
    check(L.poll(lambda: L.js("!!document.querySelector('form.label-box input')"), 8), "label box did not open")
    check(not L.held(), f"marker still held {L.held()}")
    L.page.keyboard.press("Escape")
    need(L.poll(lambda: not L.js("!!document.querySelector('form.label-box')"), 8), "label box did not close")
    # splint: the stick in your hand is whichever bench child becomes visible when the drag starts
    L.js("window.__before=new Set(__lab.root.children.filter(o=>o.visible))")
    stick = "(()=>__lab.root.children.filter(o=>o.visible&&!__before.has(o)).map(o=>[o.uuid,...__t.root(o)]))()"
    L.down(L.find("splints", L.scr(1.16, 0.2, 1.4), 60, 3))
    L.move(L.scr(0.95, 0, 0.9)); L.wait_held("splintDrag"); L.frames(2)
    a = {k[0]: k[1:] for k in L.js(stick)}
    L.move(L.scr(1.9, 0, 0.9)); L.frames(2)
    b = {k[0]: k[1:] for k in L.js(stick)}
    follow = [k for k in a if k in b and b[k][0] - a[k][0] > 0.4]
    check(follow, f"splint does not follow the pointer: {a} -> {b}")
    L.cam_same(c0, "while carrying the splint")
    L.up()
    gone = L.poll(lambda: not L.held() and not any(k[0] in follow for k in L.js(stick)), 8)
    check(gone, "splint not binned on release")
    L.cam_same(c0, "after the splint")
    return f"label box opened; splint followed {b[follow[0]][0] - a[follow[0]][0]:.2f} units and was binned"


def t06_held_pour_and_wheel(L):
    L.kit("beaker250", "conical")
    for _ in range(3):
        ok, near, ml = L.pour_bottle("water")
        need(ok, "could not put water in the beaker")
        if L.vol() >= 60:
            break
    c0, home = L.cam(), L.pos()
    b0, f0, l0 = L.vol(), L.vol("flask"), L.js("__t.lost()")
    L.down(L.find("beaker"))
    m = L.mouth("flask")
    L.move(m, 10)
    L.wait_held("vesselDrag")
    t1 = L.settle(lambda: [L.js("__t.tiltOf('beaker')")], 1e-3)[0]
    check(dist(L.pos()[::2], L.js("__t.root(__lab.beaker)")[::2]) < 1 and L.pos()[1] > home[1] + 0.2, "beaker not over the flask")
    L.page.mouse.wheel(0, -60)
    t2 = L.settle(lambda: [L.js("__t.tiltOf('beaker')")], 1e-3)[0]
    check(t2 > t1 + 0.03, f"wheel did not tip the beaker ({t1:.3f} -> {t2:.3f} rad)")
    L.cam_same(c0, "by the wheel while holding the beaker")
    y, t3, slid = m["y"], t2, None
    while L.vol("flask") - f0 < 5 and y > m["y"] - 230:
        y -= 12
        L.page.mouse.move(m["x"], y)
        L.frames(2)
        if slid is None and y < m["y"] - 20:
            slid = L.js("__t.tiltOf('beaker')")
    L.poll(lambda: L.vol("flask") - f0 >= 5, 8)
    check(slid is None or slid > t2 + 0.02, f"sliding up did not tip the beaker ({t2:.3f} -> {slid})")
    L.up()
    p = L.on_bench(home[1])
    b1, f1, lost = L.vol(), L.vol("flask"), L.js("__t.lost()") - l0
    check(f1 > f0 + 1, f"nothing poured (flask {f0:.1f} -> {f1:.1f} mL)")
    err = (b0 + f0) - (b1 + f1) - lost
    check(abs(err) <= 0.5, f"volume not conserved: beaker {b0:.1f}->{b1:.1f}, flask {f0:.1f}->{f1:.1f}, logged lost {lost:.1f}")
    check(dist(p, home) < 0.05, f"beaker not set down where it came from {f(p)}")
    L.cam_same(c0, "during the held pour")
    return f"poured {f1 - f0:.1f} mL, beaker {b0:.1f}->{b1:.1f}, splash {lost:.1f}, wheel tilt {t1:.2f}->{t2:.2f} rad"


def t07_wheel_zoom(L):
    L.kit("beaker250")
    p, c0 = L.empty(), L.cam()
    L.page.mouse.move(p["x"], p["y"]); L.page.mouse.wheel(0, -240)
    L.poll(lambda: L.cam()["d"] < c0["d"] - 0.02, 8)
    c = L.settle_cam()
    check(c["d"] < c0["d"] - 0.02, f"no zoom in ({c0['d']:.3f} -> {c['d']:.3f})")
    L.page.mouse.wheel(0, 240)
    check(L.poll(lambda: L.cam()["d"] > c["d"] + 0.02, 8), "no zoom out")
    return f"distance {c0['d']:.2f} -> {c['d']:.2f} m and back out"


def burette(L):
    L.kit("beaker250", "burette", "conical")
    ok = L.js("__edu.instruments.fillWith({id:'naoh01',kind:'liquid',name:'Sodium hydroxide 0.1 M'})")
    need(ok, "burette not filled")
    # Making the flask the working vessel moves the camera to it (deliberate, not a gesture): get that over first.
    L.js("__edu.setActive('flask')")
    L.frames(3); L.settle_cam()
    return tap_at(L)


def tap_at(L):
    m = L.mouth("flask")
    return L.find("tap", dict(x=m["x"], y=m["y"] - 40), 90, 3)


def t08_burette_tap(L):
    p, c0 = burette(L), L.cam()
    v0 = L.vol("flask")
    L.page.mouse.click(p["x"], p["y"])
    L.poll(lambda: L.vol("flask") > v0, 8)
    time.sleep(1)
    drop = L.vol("flask") - v0
    check(0.01 < drop < 0.12, f"quick click gave {drop:.3f} mL, expected one drop (~0.05)")
    L.down(tap_at(L))  # look again: the handle turns when it is used
    a = L.poll(lambda: (L.vol("flask") - v0 - drop) > 0.3, 12)
    x = L.vol("flask"); time.sleep(1); y = L.vol("flask")
    L.up()
    check(a and y > x, f"tap does not run while held ({x:.2f} -> {y:.2f} mL)")
    L.frames(2)
    s = L.vol("flask"); time.sleep(2); e = L.vol("flask")
    check(abs(e - s) < 1e-6, f"still running after release: +{e - s:.2f} mL")
    L.settle_cam(); L.cam_same(c0, "while using the tap")
    return f"drop {drop:.3f} mL, held run {s - v0 - drop:.1f} mL, stopped on release"


def t09_click_selects_bottle(L):
    L.kit("beaker250")
    h, v0 = L.pos("b:hcl"), L.vol()
    n = L.js("__edu.recorder.events.length")
    hand = "document.body.innerText.includes('Hydrochloric acid')"
    was = L.js(hand)
    p = L.find("b:hcl")
    L.page.mouse.click(p["x"], p["y"])
    ev = L.poll(lambda: L.js("n=>__edu.recorder.events.slice(n).filter(e=>JSON.stringify(e).includes('\"hcl\"'))", n), 8)
    shown = L.poll(lambda: L.js(hand), 5)
    check(ev or (shown and not was), "bottle was not selected")
    time.sleep(1.5)
    check(L.vol() == v0, "a click poured")
    check(not L.held() and L.bottle_home("hcl", h), "a click dragged the bottle")
    return f"selected ({'event ' + str(ev[0].get('type', ev[0].get('kind', ''))) if ev else 'shown in hand'}), no drag, no pour"


def t10_touch_second_finger_empty(L):
    L.kit("beaker250")
    q, at, home, c0 = L.hold_beaker_touch()
    e = L.empty(room=90, far_from=q)
    L.tdown(2, e); L.frames(2)
    L.after_second_finger(at, c0, "when finger 2 touched empty space")
    L.tmove({2: dict(x=e["x"] + (60 if e["x"] < L.w / 2 else -60), y=e["y"] + 15)}); L.frames(2)
    L.after_second_finger(at, c0, "when finger 2 moved")
    L.tup(2); L.frames(2)
    L.after_second_finger(at, c0, "when finger 2 lifted")
    L.tmove({1: dict(x=q["x"] - 110, y=q["y"] + 10)}); L.frames(2)
    now = L.settled()
    check(dist(now, at) > 0.3, f"finger 1 no longer moves the beaker {f(now)}")
    L.tup(1)
    p = L.on_bench(home[1])
    L.settle_cam(); L.cam_same(c0, "after release")
    return f"held through finger 2, put down at {f(p)}"


def t11_touch_second_finger_on_bottle(L):
    L.kit("beaker250")
    q, at, home, c0 = L.hold_beaker_touch()
    b = "b:h2so4"
    b0, p = L.pos(b), L.find("b:h2so4", r=70)
    L.tdown(2, p); L.frames(2)
    L.tmove({2: dict(x=p["x"] - 50, y=p["y"] + 25)}); L.frames(3)
    check(dist(L.pos(b), b0) < 0.02, f"finger 2 picked up the bottle too ({f(b0)} -> {f(L.pos(b))}, held={L.held()})")
    check(L.held() == ["vesselDrag"], f"held={L.held()}")
    L.after_second_finger(at, c0, "when finger 2 dragged on a bottle")
    L.tup(2); L.frames(2)
    L.after_second_finger(at, c0, "when finger 2 lifted off the bottle")
    L.tup(1); L.on_bench(home[1])
    check(dist(L.pos(b), b0) < 0.02 and L.vol() == 0, "bottle moved or poured")
    return "only the beaker was held"


def t12_touchcancel_past_edge(L):
    L.kit("beaker250")
    home = L.pos()
    p = L.find("beaker"); L.tdown(1, p)
    e = L.scr(0.3, 0, 2.15)
    need(e and e["y"] < L.h, f"bench edge is off screen {e}")
    L.tmove({1: e}, 10); L.wait_held("vesselDrag")
    at = L.settled()
    need(at[2] > 1.62, f"beaker is not past the edge: {f(at)}")
    L.tcancel()
    end = time.time() + 7
    while time.time() < end:
        b = L.js("__t.broken()")
        check(not b, f"touchCancel dropped and broke {b}")
        time.sleep(0.2)
    pos = L.on_bench(home[1])
    check(pos[2] <= 1.62, f"left past the edge {f(pos)}")
    return f"carried to {f(at)}, back at {f(pos)}"


def t13_touchcancel_bottle(L):
    L.kit("beaker250")
    h, v0 = L.pos("b:naoh01"), L.vol()
    L.tdown(1, L.find("b:naoh01", r=60)); L.tmove({1: L.mouth("beaker")}, 8)
    L.wait_held("bottleDrag"); L.frames(2)
    at = L.pos("b:naoh01")
    need(dist(at[::2], L.pos()[::2]) < 0.8, f"bottle not over the beaker {f(at)}")
    L.tcancel()
    end = time.time() + 6
    while time.time() < end:
        check(L.vol() <= v0 + 1e-6, f"touchCancel poured {L.vol() - v0:.1f} mL")
        time.sleep(0.2)
    check(not L.held(), f"still held {L.held()}")
    check(L.poll(lambda: L.bottle_home("naoh01", h), 8), f"bottle not back on the shelf: {f(L.pos('b:naoh01'))}")
    return "nothing poured, bottle back on the shelf"


def t14_blur_while_holding(L):
    L.kit("beaker250")
    home, c0 = L.pos(), L.cam()
    p = L.find("beaker"); L.down(p); L.move(dict(x=p["x"] - 120, y=p["y"] + 20))
    L.wait_held("vesselDrag"); at = L.settled()
    need(dist(at, home) > 0.3, "beaker not carried")
    L.js("window.dispatchEvent(new Event('blur'))")
    ok = L.poll(lambda: not L.held() and dist(L.pos(), home) < 0.05, 8)
    check(ok, f"after blur: held={L.held()}, beaker {f(L.pos())}, home {f(home)}")
    L.move(dict(x=p["x"] + 150, y=p["y"])); L.frames(4)
    check(not L.held() and dist(L.pos(), home) < 0.05, "a later mouse move moved the beaker")
    L.settle_cam(); L.cam_same(c0, "after blur and a later mouse move")
    L.up()
    return "went home, later moves ignored"


def t15_blur_while_tap_held(L):
    p = burette(L); v0 = L.vol("flask")
    L.down(p)
    need(L.poll(lambda: L.vol("flask") > v0 + 0.3, 12), "tap not running")
    L.js("window.dispatchEvent(new Event('blur'))")
    L.frames(2)
    s = L.vol("flask"); time.sleep(2.5); e = L.vol("flask")
    L.up()
    check(abs(e - s) < 1e-6, f"tap kept running after blur: +{e - s:.2f} mL in 2.5 s")
    return f"stopped at {s - v0:.1f} mL"


def t16_touch_pinch_and_orbit(L):
    L.kit("beaker250")
    a, c0 = L.js("__t.all()"), L.cam()
    es = L.js("()=>__t.empties(14,26)")
    pair = [(p, q) for p in es for q in es if 50 < q["x"] - p["x"] < 160 and abs(p["y"] - q["y"]) < 30 and p["x"] > 80 and q["x"] < L.w - 80]
    need(pair, "no two empty points for a pinch")
    p, q = pair[0]
    L.tdown(1, p); L.tdown(2, q)
    L.tmove({1: dict(x=p["x"] - 60, y=p["y"]), 2: dict(x=q["x"] + 60, y=q["y"])}, 8)
    L.tup(2); L.tup(1)
    c1 = L.settle_cam()
    check(abs(c1["d"] - c0["d"]) > 0.03, f"pinch did not zoom ({c0['d']:.3f} -> {c1['d']:.3f})")
    e = L.empty(room=120)
    L.tdown(1, e); L.tmove({1: dict(x=e["x"] + 90, y=e["y"] + 5)}); L.tup(1)
    c2 = L.settle_cam()
    check(dist(c1["p"], c2["p"]) > 0.05, "one finger did not orbit")
    b = L.js("__t.all()")
    check(all(dist(a[k], b[k]) < 1e-3 for k in a), "objects moved during pinch / orbit")
    bk = L.find("beaker"); e = L.empty(room=60, far_from=bk)
    L.tdown(1, e); L.frames(1); L.tdown(2, bk); top = 0
    s = 1 if bk["x"] > e["x"] else -1
    for k in range(1, 9):
        L.tmove({1: dict(x=e["x"] - s * 4 * k, y=e["y"]), 2: dict(x=bk["x"] + s * 9 * k, y=bk["y"])}, 1); L.frames(1)
        top = max(top, dist(L.pos(), a["beaker"]))
        check(top < POS_EPS and "vesselDrag" not in L.held(), f"2nd finger of a pinch lifted the beaker (moved {top:.2f}, held={L.held()})")
    L.tup(2); L.tup(1)
    p = L.on_bench(a["beaker"][1])
    check(dist(p, a["beaker"]) < POS_EPS, f"beaker moved to {f(p)}")
    return f"pinch {c0['d']:.2f}->{c1['d']:.2f} m, orbit {dist(c1['p'], c2['p']):.2f} m, beaker still"


def t17_walk_mode(L):
    w = lambda: L.js("__t.walk()")
    xz = lambda s: [s["x"], s["z"]]
    L.kit("beaker250")
    L.js("__lab.setMode('walk')"); L.frames(3)
    need(w()["mode"] == "walk", "not walking")
    L.js("__lab.walker.yaw += Math.PI; __lab.walker.pitch = -0.45"); L.frames(3)  # face the open room, looking down
    a = w(); L.page.keyboard.down("w")
    L.poll(lambda: dist(xz(w()), xz(a)) > 0.25, 10); L.page.keyboard.up("w")
    b = w(); key = dist(xz(a), xz(b))
    check(key > 0.2, f"W moved {key:.2f} m")
    L.frames(3); s = w(); L.frames(3)
    check(dist(xz(s), xz(w())) < 0.01, "still walking after W was released")
    a = w()
    e = L.poll(lambda: L.js("[[520,250],[480,200],[600,260],[420,180]].map(([x,y])=>({x,y})).find(p=>__t.canvas(p.x,p.y))"), 15)
    need(e, "no free canvas to look around on")
    L.tdown(1, e); L.tmove({1: dict(x=e["x"] - 100, y=e["y"])}); L.tup(1); L.frames(2)
    b = w(); look = abs(b["yaw"] - a["yaw"])
    check(look > 0.1 and dist(xz(a), xz(b)) < 0.02, f"look drag: yaw changed {look:.3f}, walked {dist(xz(a), xz(b)):.2f}")
    # floor tap: the pixel of the floor 1.2-2 m ahead of the feet
    glide = 0
    for ahead in (1.3, 1.7, 2.1):
        a = w()
        fp = L.js("""d=>{const w=__lab.walker,v=__lab.camera.position.clone();v.set(w.x-Math.sin(w.yaw)*d,0,w.z-Math.cos(w.yaw)*d);return __lab.rootScreen(__lab.root.worldToLocal(v))}""", ahead)
        if not fp or not (0 < fp["x"] < L.w and 0 < fp["y"] < L.h) or not L.js("p=>__t.canvas(p.x,p.y)", fp):
            continue
        L.tdown(1, fp); L.tup(1)
        L.poll(lambda: dist(xz(w()), xz(a)) > 0.3, 8)
        L.poll(lambda: not w()["gliding"], 10)
        glide = dist(xz(w()), xz(a))
        if glide > 0.3:
            break
    check(glide > 0.3 and w()["mode"] == "walk", f"floor tap did not glide ({glide:.2f} m)")
    # joystick and look together
    joy = L.js("(()=>{const r=document.getElementById('joy').getBoundingClientRect();const p={x:r.left+r.width/2,y:r.top+r.height/2};const e=document.elementFromPoint(p.x,p.y);return e&&e.closest('#joy')?p:null})()")
    need(joy, "joystick not reachable")
    L.js("__lab.walker.yaw += Math.PI"); L.frames(2)
    a = w()
    L.tdown(1, joy); L.tmove({1: dict(x=joy["x"], y=joy["y"] - 38)}, 3)
    L.tdown(2, e); L.tmove({2: dict(x=e["x"] - 100, y=e["y"])}, 8); L.frames(2)
    b = w()
    check(b["sy"] > 0.5, f"joystick let go of while looking (stick {b['sy']:.2f})")
    check(abs(b["yaw"] - a["yaw"]) > 0.1, f"look did not work with the joystick held (yaw {b['yaw'] - a['yaw']:.3f})")
    L.tup(2); L.frames(2)
    check(w()["sy"] > 0.5, "lifting the look finger let go of the joystick")
    L.poll(lambda: dist(xz(w()), xz(a)) > 0.15, 6)
    both = dist(xz(w()), xz(a))
    check(both > 0.1, f"joystick moved {both:.2f} m")
    L.tup(1); L.frames(2)
    check(abs(w()["sy"]) < 1e-6, "joystick did not centre on release")
    return f"W {key:.2f} m, look {look:.2f} rad, glide {glide:.2f} m, joystick {both:.2f} m + look {abs(b['yaw'] - a['yaw']):.2f} rad"


def t18_keys_and_mode_while_holding(L):
    """Keys wait while the hand is busy. If the lab itself changes mode, what is held goes back."""
    L.kit("beaker250")
    home = L.pos()
    p = L.find("beaker"); L.down(p); L.move(dict(x=p["x"] - 120, y=p["y"] + 20))
    L.wait_held("vesselDrag"); held_at = L.settled()
    L.page.keyboard.press("q"); L.page.keyboard.press("Enter"); L.page.keyboard.press("Control+z"); L.frames(4)
    check(L.js("__lab.mode") == "bench" and L.held(), "a key acted while the beaker was held")
    check(dist(held_at, L.pos()) < 1e-3, "a key moved the held beaker")
    L.js("__lab.setMode('walk')")
    ok = L.poll(lambda: not L.held() and abs(L.pos()[1] - home[1]) < 0.03, 8)
    check(ok, f"in walk mode: held={L.held()}, beaker at {f(L.pos())} (bench height {home[1]:.2f})")
    a = L.settled(); L.page.mouse.move(p["x"] + 100, p["y"]); L.frames(4)
    check(dist(a, L.pos()) < 1e-3, "a later mouse move moved the beaker")
    L.up()
    check(not L.js("__t.broken()").__len__(), "beaker broke")
    L.page.keyboard.press("q")  # already standing: harmless
    return f"keys waited; beaker back at rest {f(a)}"


def t19_release_over_header(L):
    L.kit("beaker250")
    home, c0 = L.pos(), L.cam()
    btn = L.js("(()=>{for(const b of document.querySelectorAll('header button, #lb-practicals, #lb-inventory')){const r=b.getBoundingClientRect(),p={x:r.left+r.width/2,y:r.top+r.height/2},e=document.elementFromPoint(p.x,p.y);if(r.width&&e&&e.closest('button')===b)return p}return null})()")
    need(btn, "no header button")
    p = L.find("beaker"); L.down(p); L.move(dict(x=p["x"] - 100, y=p["y"])); L.wait_held("vesselDrag")
    L.move(btn, 8)
    need(not L.js("p=>__t.canvas(p.x,p.y)", btn), "pointer is still over the canvas")
    L.up()
    check(L.poll(lambda: not L.held(), 5), f"still held after release over the header: {L.held()}")
    # Pointing at the header aims past the far edge of the bench, so the app may let the beaker fall there;
    # that ends the drag too. What must not happen is a beaker still held or floating.
    broke = L.poll(lambda: L.js("__t.broken()"), 4)
    pos = L.settled() if broke else L.on_bench(home[1])
    L.move(dict(x=p["x"] + 120, y=p["y"])); L.frames(4)
    check(not L.held() and dist(L.pos(), pos) < 1e-3, "beaker still follows the mouse")
    L.settle_cam(); L.cam_same(c0, "after releasing over the header")
    return "drag ended; beaker fell past the far edge and broke" if broke else f"drag ended, beaker at {f(pos)}"


def t20_blur_mid_pour(L):
    """Losing the window in the middle of a pour moves no more liquid."""
    L.kit("beaker250", "conical")
    for _ in range(3):
        need(L.pour_bottle("water")[0], "could not put water in the beaker")
        if L.vol() >= 60:
            break
    home = L.pos()
    L.down(L.find("beaker"))
    m = L.mouth("flask")
    L.move(m, 10)
    L.wait_held("vesselDrag")
    # In one step of the page, with liquid on its way over the lip: read, lose the window, read again.
    L.js("""()=>{window.__cut=null;const look=()=>{const d=__lab.vesselDrag;
      if(d&&!d.releasing&&d.pending>0.005){const a=__t.vol('flask'),b=__t.vol('beaker'),p=d.pending;
        window.dispatchEvent(new Event('blur'));
        window.__cut={pending:p,flask:__t.vol('flask')-a,beaker:__t.vol('beaker')-b};return}
      requestAnimationFrame(look)};look()}""")
    y = m["y"]
    while y > m["y"] - 230 and not L.js("window.__cut"):
        y -= 12
        L.page.mouse.move(m["x"], y)
        L.frames(2)
    need(L.poll(lambda: L.js("window.__cut"), 8), "the pour never started")
    cut, after = L.js("window.__cut"), L.vol("flask")
    check(cut["flask"] == 0 and cut["beaker"] == 0, f"cancelling poured {cut['flask']:.3f} mL")
    ok = L.poll(lambda: not L.held() and dist(L.pos(), home) < 0.05, 8)
    check(ok, f"beaker did not go home: {f(L.pos())}")
    check(L.vol("flask") == after, "liquid went on moving after the window was lost")
    L.up()
    return f"{cut['pending']:.3f} mL on its way stayed in the beaker, which went home"


def t21_enter_while_walking(L):
    """Enter pours at the bench, and does nothing while walking."""
    L.kit("beaker250")
    L.js("__edu.select('water')")
    need(L.poll(lambda: L.js("__lab.selectedId") == "water", 5), "water not selected")
    pours = "__edu.recorder.events.filter(e=>e.type==='pour').length"
    L.js("document.activeElement&&document.activeElement.blur()")
    L.js("__lab.setMode('walk')"); L.frames(3)
    need(L.js("__t.walk()")["mode"] == "walk", "not walking")
    n, v0 = L.js(pours), L.vol()
    for _ in range(3):
        L.page.keyboard.press("Enter"); L.frames(3)
    time.sleep(2)
    check(L.vol() == v0 and L.js(pours) == n, f"Enter poured while walking ({v0} -> {L.vol()} mL)")
    check(L.js("__lab.selectedId") == "water", "walking lost the selected reagent")
    L.js("__lab.setMode('bench')"); L.frames(3); L.settle_cam()
    L.page.keyboard.press("Enter")
    check(L.poll(lambda: L.vol() > v0 + 1, 20), "Enter no longer pours at the bench")
    v1 = L.vol()
    # The Add button on the context bar stays in view while walking, and keeps the focus after a click.
    add = "[...document.querySelectorAll('#ctx-actions button')].find(b=>b.textContent.trim()==='Add')"
    L.poll(lambda: not L.js("!!__lab.busy"), 15)
    L.js("__edu.select('water')"); need(L.poll(lambda: L.js(f"!!{add}"), 5), "no Add button")
    L.js(f"{add}.focus()"); L.page.keyboard.press("q"); L.frames(3)
    need(L.js("__t.walk()")["mode"] == "walk", "Q did not stand up")
    for how in ("left in focus", "focused again"):
        L.page.keyboard.press("Enter"); L.page.keyboard.press("Space") if how == "left in focus" else None
        L.frames(3); L.js(f"{add}&&{add}.focus()")
    L.page.keyboard.press("Enter"); time.sleep(2)
    check(L.vol() == v1, f"the Add button poured from Enter while walking ({v1} -> {L.vol()} mL)")
    return f"nothing poured while walking, by key or by the button in focus; +{v1 - v0:.0f} mL at the bench"


def t22_escape_closes_one_thing(L):
    """Escape closes the card in front and leaves the selected reagent; with nothing open it puts the reagent down."""
    L.kit("beaker250")
    L.js("__edu.select('water')")
    sel = lambda: L.js("__lab.selectedId")
    need(L.poll(lambda: sel() == "water", 5), "water not selected")
    blur = lambda: L.js("document.activeElement&&document.activeElement.blur()")
    esc = lambda: (L.page.keyboard.press("Escape"), L.frames(3))
    L.js("document.querySelector('#dock [data-open=\"safety\"]').click()"); L.frames(2); blur()
    need(not L.js("document.getElementById('panel').hidden"), "the card did not open")
    esc()
    check(L.js("document.getElementById('panel').hidden"), "Escape did not close the card")
    check(sel() == "water", "closing a card cleared the selected reagent")
    L.page.keyboard.press("i"); L.frames(2); blur()
    need(not L.js("document.getElementById('inventory').hidden"), "the drawer did not open")
    esc()
    check(L.js("document.getElementById('inventory').hidden"), "Escape did not close the drawer")
    check(sel() == "water", "closing the drawer cleared the selected reagent")
    L.js("__lab.onWorldPick('stock','hcl')"); L.frames(2); blur()
    need(not L.js("document.getElementById('hud-card').hidden"), "the info card did not open")
    esc()
    check(L.js("document.getElementById('hud-card').hidden"), "Escape did not close the info card")
    check(sel() == "water", "closing the info card cleared the selected reagent")
    # The enlarged label, with the focus moved off it by a click on the picture.
    L.js("__edu.select('hcl')"); need(L.poll(lambda: sel() == "hcl", 5), "acid not selected")
    L.js("document.querySelector('#dock [data-open=\"reagent\"]').click()"); L.frames(2)
    need(L.poll(lambda: L.js("!!document.querySelector('#panel .label-img')"), 5), "no label in the reagent card")
    L.js("document.querySelector('#panel .label-img').click()"); blur(); L.frames(2)
    box = "(b=>!!b&&!b.hasAttribute('hidden'))(document.getElementById('lightbox'))"
    need(L.js(box), "the label did not enlarge")
    esc()
    check(not L.js(box), "Escape did not close the enlarged label")
    check(not L.js("document.getElementById('panel').hidden"), "Escape closed the card behind the label too")
    esc()
    check(L.js("document.getElementById('panel').hidden") and sel() == "hcl", "closing the card cleared the selected reagent")
    # Escape in the drawer's search box still clears the search.
    L.page.keyboard.press("i"); L.page.click("#inv-q"); L.page.keyboard.type("acid"); esc()
    check(L.js("document.getElementById('inventory').hidden") and L.js("document.getElementById('inv-q').value") == "", "Escape left the old search in the drawer")
    check(sel() == "hcl", "Escape in the search box cleared the selected reagent")
    blur(); esc()
    check(not sel(), "Escape with nothing open no longer puts the reagent down")
    return "card, drawer, info card and enlarged label closed one at a time; reagent put down last"


TESTS = [t01_empty_drag_orbits, t02_beaker_drag, t03_bottle_pour, t04_hotplate_slide, t05_marker_and_splint, t06_held_pour_and_wheel, t07_wheel_zoom,
         t08_burette_tap, t09_click_selects_bottle, t10_touch_second_finger_empty, t11_touch_second_finger_on_bottle, t12_touchcancel_past_edge,
         t13_touchcancel_bottle, t14_blur_while_holding, t15_blur_while_tap_held, t16_touch_pinch_and_orbit, t17_walk_mode, t18_keys_and_mode_while_holding, t19_release_over_header, t20_blur_mid_pour, t21_enter_while_walking, t22_escape_closes_one_thing]
TOUCH = {10, 11, 12, 13, 16, 17}


def main():
    results, errors, t0 = [], [], time.time()

    def save():
        n = {s: sum(r["status"] == s for r in results) for s in ("PASS", "FAIL", "SKIP")}
        with open(OUT, "w") as fh:
            json.dump(dict(base=BASE, seconds=round(time.time() - t0), summary=n, results=results, pageErrors=errors), fh, indent=1)
        return n

    def report(num, name, status, detail, secs):
        results.append(dict(n=num, name=name, status=status, detail=detail, seconds=round(secs, 1)))
        print(f"{status} {num:02d} {name} — {detail}", flush=True)
        save()

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
        for num, fn in enumerate(TESTS, 1):
            if ONLY and num not in ONLY:
                continue
            name, t, lab = fn.__name__[4:], time.time(), None
            try:
                lab = Lab(browser, num in TOUCH)
                status, detail = "PASS", fn(lab)
            except (Fail, Setup) as e:
                status, detail = "FAIL", str(e)
            except Exception as e:
                status, detail = "FAIL", "SETUP: test crashed: " + (str(e).splitlines() or [""])[0]
                traceback.print_exc()
            if lab:
                if status == "FAIL":
                    try:
                        lab.page.screenshot(path=os.path.join(os.path.dirname(OUT), f"fail-{PORT}-{num:02d}.png"))
                    except Exception:
                        pass
                errors += [f"test {num:02d}: {e}" for e in lab.errors]
                lab.close()
            report(num, name, status, detail, time.time() - t)
        browser.close()
    last = len(TESTS) + 1
    if not ONLY or last in ONLY:
        if results:
            report(last, "no_page_errors", "FAIL" if errors else "PASS", "; ".join(errors)[:600] or f"none in {len(results)} tests", 0)
        else:
            report(last, "no_page_errors", "SKIP", "no other test ran", 0)
    n = save()
    print(f"{n['PASS']} passed, {n['FAIL']} failed, {n['SKIP']} skipped in {time.time() - t0:.0f} s -> {OUT}")
    sys.exit(1 if n["FAIL"] else 0)


if __name__ == "__main__":
    main()
