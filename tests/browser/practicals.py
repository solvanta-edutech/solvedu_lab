#!/usr/bin/env python3
"""Regression suite: guided practicals (P1-P9) and workstation features (W1-W9).

usage: python3 practicals.py [base-url] [--only h2,W4] [--shots]
Input is real (mouse, keyboard, UI clicks). Debug hooks only fetch kit from the stores, aim or
place the walker, shorten heating, and read state. Exit code 1 if anything fails.
"""
import json, math, os, re, sys, time, traceback
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ONLY = None
if "--only" in sys.argv:
    ONLY = sys.argv[sys.argv.index("--only") + 1].split(",")
    ARGS = [a for a in ARGS if a != ",".join(ONLY)]
BASE = (ARGS[0] if ARGS else "http://localhost:4173").rstrip("/")
PORT = urlparse(BASE).port or 80
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, f"practicals-{PORT}.json")
SHOTS = "--shots" in sys.argv

HELPERS = r"""
(() => {
  const L = window.__lab, E = window.__edu;
  const canvas = L.renderer.domElement;
  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  // All mesh corners of an object, in world space.
  const corners = (obj) => {
    const pts = [];
    obj.updateWorldMatrix(true, true);
    obj.traverse((m) => {
      if (!m.isMesh || !m.geometry || !shown(m) || !(m.layers.mask & 1)) return;
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
      const { min, max } = g.boundingBox; if (!isFinite(min.x)) return;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z])
        pts.push(min.clone().set(x, y, z).applyMatrix4(m.matrixWorld));
    });
    return pts;
  };
  const toScreen = (v) => {
    const p = v.clone().project(L.camera), r = canvas.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, z: p.z };
  };
  const centre = (obj) => {
    const c = corners(obj); if (!c.length) return null;
    const lo = c[0].clone(), hi = c[0].clone();
    for (const p of c) { lo.min(p); hi.max(p); }
    return lo.add(hi).multiplyScalar(0.5);
  };
  const MATCH = {
    item: (id) => (o) => o.userData.itemId === id,
    beaker: () => (o) => !!o.userData.isBeaker,
    flask: () => (o) => !!o.userData.isFlask,
    tap: () => (o) => !!o.userData.buretteTap,
    tube: () => (o) => !!o.userData.buretteTube,
    station: (id) => (o) => o.userData.station === id,
    tool: (id) => (o) => o.userData.handTool === id,
    hotplate: () => (o) => o === L.hotplate,
  };
  const onCanvas = (x, y) => document.elementFromPoint(x, y) === canvas;
  // A pixel whose own pick() returns the wanted object: the best-surrounded of a grid of hits.
  const find = (kind, id) => {
    const match = MATCH[kind](id), objs = [];
    L.scene.updateMatrixWorld(true);
    L.root.traverse((o) => { if (match(o) && shown(o)) objs.push(o); });
    const r = canvas.getBoundingClientRect();
    let hits = [], blocked = 0;
    for (const o of objs) {
      const c = corners(o).map(toScreen).filter((p) => p.z < 1);
      if (!c.length) continue;
      const x0 = Math.max(r.left + 2, Math.min(...c.map((p) => p.x))), x1 = Math.min(r.right - 2, Math.max(...c.map((p) => p.x)));
      const y0 = Math.max(r.top + 2, Math.min(...c.map((p) => p.y))), y1 = Math.min(r.bottom - 2, Math.max(...c.map((p) => p.y)));
      if (x1 < x0 || y1 < y0) continue;
      const N = 9;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const x = x0 + (x1 - x0) * (i + .5) / (N + 1), y = y0 + (y1 - y0) * (j + .5) / (N + 1);
        const h = L.pick({ clientX: x, clientY: y, x, y });
        if (!h || !match(h)) continue;
        if (!onCanvas(x, y)) { blocked++; continue; }
        hits.push({ x, y, i, j });
      }
      if (hits.length) break;
    }
    if (!hits.length) return { miss: true, objs: objs.length, blocked };
    const score = (h) => hits.filter((q) => Math.abs(q.i - h.i) <= 1 && Math.abs(q.j - h.j) <= 1).length;
    hits.sort((a, b) => score(b) - score(a));
    return { x: hits[0].x, y: hits[0].y };
  };
  const worldTarget = (k, v) => {
    let f = null;
    L.world.targets.forEach((t) => { if (!f && t.userData[k] === v && !t.userData.onBench && shown(t)) f = t; });
    if (!f) L.root.traverse((o) => { if (!f && o.userData[k] === v && shown(o)) f = o; });
    return f;
  };
  // Turn the walker's head to a world point.
  const look = (p) => {
    const w = L.walker, dx = p.x - w.x, dz = p.z - w.z;
    w.cancelGlide();
    w.yaw = Math.atan2(-dx, -dz);
    w.pitch = Math.atan2(p.y - 1.6, Math.hypot(dx, dz));
  };
  const evs = (type, from = 0) => E.recorder.events.slice(from).filter((e) => e.type === type);
  const cam = () => [L.camera.position, L.controls.target].flatMap((v) => [v.x, v.y, v.z]);
  window.__t = { find, toScreen, centre, corners, onCanvas, worldTarget, look, evs, cam, shown };
})()
"""


# EDULABS_KEEP=on: a click picks things up, and every reagent is opened, tipped, dripped or scooped by hand.
HAND = os.environ.get("EDULABS_KEEP") == "on"


class Fail(Exception):
    pass


class Lab:
    def __init__(self, browser, seed=None):
        self.ctx = browser.new_context(viewport={"width": 1000, "height": 640})
        # Press-and-drag, unless EDULABS_KEEP=on (holding.py tests what a click picks up).
        self.ctx.add_init_script(f"try {{ localStorage.setItem('edulabs-keep', '{os.environ.get('EDULABS_KEEP', 'off')}') }} catch {{}}")
        self.p = self.ctx.new_page()
        self.p.set_default_timeout(30000)
        self.errors = []
        self.p.on("pageerror", lambda e: self.errors.append(str(e)[:300]))
        self.p.goto(BASE + "/?debug" + (f"&seed={seed}" if seed else ""), wait_until="load", timeout=90000)
        self.p.wait_for_function("window.__lab && window.__edu", timeout=90000)
        time.sleep(3)
        self.p.evaluate(HELPERS)
        # Draw fewer pixels (software rendering is slow); layout, picking and input are unaffected.
        self.p.evaluate("""() => { try { const L = __lab; L.perf.ratio = 0.35; L.renderer.setPixelRatio(0.35);
          L.renderer.setSize(L.host.clientWidth, L.host.clientHeight); } catch (e) {} }""")

    def close(self):
        self.ctx.close()

    # ---- basics
    def js(self, code, arg=None):
        return self.p.evaluate(code, arg)

    def until(self, code, what, timeout=30, arg=None):
        end = time.time() + timeout
        while True:
            v = self.js(code, arg)
            if v:
                return v
            if time.time() > end:
                raise Fail(f"timed out: {what}")
            time.sleep(0.08)

    def frames(self, n=2):
        self.js("(n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r(1)); f(); })", n)

    def settle(self):
        """No pour running, camera and beaker at rest."""
        self.until("() => !__lab.busy && !__lab.camTween && (__lab.hand.thing || (!__lab.vesselDrag && !__lab.bottleDrag && !__lab.reagent))", "scene to settle", 40)
        self.frames(2)

    def ppe(self):
        self.js("() => document.querySelectorAll('#ppe .chip').forEach((x) => x.click())")

    def kit(self, *ids):
        for i in ids:
            self.js("(i) => __edu.takeApparatus(i)", i)
        self.frames(3)

    def stock(self, *ids):
        for i in ids:
            if not self.js("(i) => __edu.takeStock(i)", i):
                raise Fail(f"no room for {i}")
        self.frames(3)

    def count(self, type_):
        return self.js("(t) => __t.evs(t).length", type_)

    def clear_ui(self):
        """Close the side card and fold the guide, with their own buttons."""
        if self.js("() => !document.getElementById('panel').hidden"):
            self.p.click("#card-x")
        if self.js("() => !document.getElementById('guide').classList.contains('collapsed')"):
            self.p.click("#guide-head")

    def choose(self, tid):
        if self.js("() => document.getElementById('guide').classList.contains('collapsed')"):
            self.p.click("#guide-head")
        self.p.select_option("#task", tid)
        self.until("(id) => __edu.task.id === id", "practical chosen", arg=tid)
        self.clear_ui()

    def backpack(self, on):
        """The dock and the room buttons live in the backpack."""
        if self.js("() => document.body.classList.contains('backpack')") != on:
            self.js("() => document.activeElement && document.activeElement.blur()")
            self.p.keyboard.press("Tab")  # an open card covers the backpack button at this window size

    def open_card(self, key):
        if self.js("(k) => document.getElementById('panel').hidden || document.getElementById('panel').dataset.card !== k", key):
            self.backpack(True)
            self.p.click(f"#dock [data-open={key}]")
            self.backpack(False)

    def go(self, spot):
        self.backpack(True)
        # The guide card lies over some of these buttons at this window size: use the keyboard.
        self.p.focus(f"#hud-go [data-go={spot}]")
        self.p.keyboard.press("Enter")
        self.backpack(False)

    def put_down(self):
        if self.js("() => !!__lab.hand.thing"):
            self.js("() => document.activeElement && document.activeElement.blur()")
            self.p.keyboard.press("Escape")
            self.until("() => !__lab.hand.thing && !__lab.reagent", "put back", 10)
            return
        for sel in ("#hand-x", "#ctx-x"):
            if self.p.is_visible(sel):
                self.p.click(sel)
                self.frames(1)

    # ---- pointer
    def at(self, kind, id=None, timeout=12):
        end = time.time() + timeout
        views = ["room", "bench", "overhead"]
        while True:
            q = self.js("([k, i]) => __t.find(k, i)", [kind, id])
            if not q.get("miss"):
                return q["x"], q["y"]
            if views and time.time() > end - timeout + 1:  # out of view: step back, as a learner would
                self.p.click(f"[data-cam={views.pop(0)}]")
                self.frames(2)
                self.settle()
                continue
            if time.time() > end:
                raise Fail(f"no clickable pixel for {kind} {id or ''}: {q}")
            time.sleep(0.4)

    def tap(self, kind, id=None):
        self.settle()
        x, y = self.at(kind, id)
        self.p.mouse.move(x, y)
        self.p.mouse.down()
        self.p.mouse.up()
        self.frames(1)

    def hold_until(self, kind, id, cond, what, timeout=60):
        self.settle()
        x, y = self.at(kind, id)
        self.p.mouse.move(x, y)
        self.p.mouse.down()
        try:
            self.until(cond, what, timeout)
        finally:
            self.p.mouse.up()
        self.frames(1)

    def drag(self, a, b, steps=8, release=True):
        self.p.mouse.move(*a)
        self.p.mouse.down()
        for i in range(1, steps + 1):
            self.p.mouse.move(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
        self.frames(2)
        if release:
            self.p.mouse.up()

    def mouth(self, v="beaker"):
        q = self.js("(v) => __lab.vesselScreen(v)", v)
        return q["x"], q["y"]

    # ---- reagents
    def take(self, item):
        """By hand: open it if it has a cap, then click it."""
        if self.js("(i) => __lab.reagent?.id === i || (__lab.hand.thing && __lab.bottleDrag?.itemId === i)", item):
            return
        self.put_down()
        self.settle()
        if self.js("(i) => ['pour', 'scoop'].includes(__lab.styleOf(i)) && !__lab.isOpen(i)", item):
            x, y = self.at("item", item)
            self.p.mouse.click(x, y, button="right")
            self.until("(i) => __lab.isOpen(i)", f"{item} opened", 10, item)
            self.frames(4)
        self.tap("item", item)
        self.until("() => __lab.hand.thing", f"{item} in the hand", 10)

    def pour_by_hand(self, item, into, ml=10):
        self.take(item)
        style = self.js("(i) => __lab.styleOf(i)", item)
        ml = {"water": 21, "diwater": 29}.get(item, ml)  # their fixed dose is 20 cm³; a poured bottle is levelled at 0.7 of this
        q = self.mouth(into)
        self.p.mouse.move(*q, steps=8)
        self.until("(v) => (__lab.reagent ?? __lab.bottleDrag)?.target === v", f"{item} over the {into}", 10, into)
        v0 = self.js("(v) => __edu.vessels[v].volumeMl", into)
        gained = "([v, a]) => __edu.vessels[v].volumeMl > a"
        if style == "squeeze":
            self.p.mouse.down()
            self.until(gained, f"{item} squeezed in", 30, [into, v0 + ml])
            self.p.mouse.up()
        elif style == "pour":
            for _ in range(60):
                if self.js(gained, [into, v0 + ml * 0.7]):
                    break
                if self.js("() => __lab.reagent.rate < 4"):
                    self.p.mouse.wheel(0, 20)
                self.frames(1)
            for _ in range(10):
                self.p.mouse.wheel(0, -60)
        else:
            self.p.mouse.click(*q)
            if style == "drop":
                self.until(gained, "a drop landed", 10, [into, v0])
        self.frames(3)
        if style != "scoop":
            self.put_down()

    def pick(self, item):
        if HAND:
            return self.take(item)
        if self.js("() => __lab.selectedId") != item:
            self.tap("item", item)
            self.until("(i) => __lab.selectedId === i", f"{item} picked up by a click", 10, item)

    def pour(self, item, how="tap", into="beaker"):
        n = self.js("(i) => __t.evs('pour').filter((e) => e.detail.item === i && e.detail.accepted).length", item)
        if HAND:
            self.pour_by_hand(item, into)
        elif how == "drag":
            self.settle()
            self.drag(self.at("item", item), self.mouth(into))
        else:
            self.pick(item)
            self.settle()
            if how == "enter":
                self.p.keyboard.press("Enter")
            else:
                self.tap(into)
        self.until("([i, n]) => __t.evs('pour').filter((e) => e.detail.item === i && e.detail.accepted).length > n",
                   f"{item} poured ({how})", 30, [item, n])
        self.settle()

    # ---- practical state
    def ticks(self):
        return self.js("() => [...document.querySelectorAll('#task-body .steps li')].map((l) => l.classList.contains('ok'))")

    def complete(self, timeout=40):
        try:
            self.until("() => __edu.task.complete", "practical complete", timeout)
        except Fail:
            raise Fail(f"not complete: steps {self.ticks()} flags {self.js('() => __edu.task.flags')}")
        t = self.ticks()
        if not t or not all(t):
            raise Fail(f"complete but ticks are {t}")
        return f"{len(t)}/{len(t)} steps ticked"

    def flag(self, name, timeout=30):
        self.until("(n) => !!__edu.task.flags[n]", f"flag {name}", timeout, name)

    def test_gas(self, kind):
        self.p.click("#readout")
        self.p.click(f"#{kind}")
        self.clear_ui()

    # ---- walking
    def walk(self):
        self.p.click("#lb-walk")
        self.until("() => __lab.mode === 'walk'", "walk mode", 10)

    def stand(self, x, z):
        self.js("([x, z]) => { __lab.walker.cancelGlide(); __lab.walker.x = x; __lab.walker.z = z; }", [x, z])

    def aim(self, key, val, focus):
        """Look at a world object until the lab's own reticle focus reports it."""
        end = time.time() + 15
        while time.time() < end:
            self.js("""([k, v]) => { const o = __t.worldTarget(k, v); if (o) __t.look(__t.centre(o)); }""", [key, val])
            self.frames(5)
            f = self.js("() => __lab.ix.focus && __lab.ix.focus.id")
            if f and f.startswith(focus):
                return f
        raise Fail(f"reticle never focused {val} (last focus {f})")

    def aim_bench(self, ws, focus, frac=0.0):
        """Stand at a bench and look at its top."""
        self.js("(w) => { const s = __lab.benches.get(w).stand; __lab.walker.cancelGlide(); __lab.walker.x = s.x; __lab.walker.z = s.z; }", ws)
        for dx in (frac, 0.0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4):
            for dz in (0.3, 0.8, 0.0):
                self.js("""([w, dx, dz]) => { const v = __lab.rootOf({ x: dx, z: dz }, 0, w); __t.look(__lab.root.localToWorld(v)); }""", [ws, dx, dz])
                self.frames(5)
                f = self.js("() => __lab.ix.focus && __lab.ix.focus.id")
                if f and re.match(focus, f):
                    return f
        raise Fail(f"no focus {focus} at {ws} (last {f})")


def check(ok, msg):
    if not ok:
        raise Fail(msg)


# ------------------------------------------------------------------ practicals
def start(L, tid, *kit):
    L.ppe()
    L.choose(tid)
    L.kit(*kit)


def P_h2(L):
    start(L, "h2", "beaker250")
    L.pour("hcl", "tap")
    L.pour("mg", "tap")
    L.flag("bubbles")
    L.test_gas("splint")
    return L.complete()


def P_co2(L):
    start(L, "co2", "beaker250")
    L.pour("hcl", "drag")
    L.pour("caco3", "drag")
    L.flag("bubbles")
    L.test_gas("limewater")
    return L.complete()


def P_neut(L):
    start(L, "neut", "beaker250")
    for _ in range(2):
        L.pour("naoh", "enter")
    L.pour("phth", "enter")
    L.flag("pink")
    for _ in range(4):
        L.pour("hcl", "enter")
        L.frames(6)
        if L.js("() => !!__edu.task.flags.neutral"):
            break
    return L.complete()


def P_ppt(L):
    start(L, "ppt", "beaker250")
    L.pour("cuso4", "tap")
    L.pour("naoh", "drag")
    return L.complete()


def P_disp(L):
    start(L, "disp", "beaker250")
    L.pour("cuso4", "enter")
    L.pour("mg", "drag")
    return L.complete(90)


def P_carb(L):
    start(L, "carb", "beaker250")
    L.pour("na2co3", "tap")
    L.pour("water", "drag")
    L.pour("phth", "tap")
    L.flag("pink")
    n = 0
    while not L.js("() => !!__edu.task.flags.neutral"):
        check(n < 6, "pink never disappeared")
        L.pour("hcl01", "enter"); n += 1
        L.frames(8)
    L.pour("mo", "tap")
    while not L.js("() => !!__edu.task.flags.moEnd"):
        check(n < 12, "methyl orange never turned")
        L.pour("hcl01", "enter"); n += 1
        L.frames(8)
    return L.complete() + f", {n} pours of acid"


def record(L, kind):
    """Tap the burette tube for the eye-level view and type the reading."""
    ev = "burette-initial" if kind == "initial" else "titre"
    n = L.count(ev)
    L.tap("tube")
    L.until("() => __lab.atEyeLevel && !document.getElementById('readpop').hidden", "eye-level reading box", 15)
    L.settle()
    L.p.fill("#readpop-in", L.js("() => __edu.set.burette.correctReading().toFixed(2)"))
    L.p.press("#readpop-in", "Enter")
    L.until("([e, n]) => __t.evs(e).length > n", f"{kind} reading recorded", 10, [ev, n])
    L.settle()


VOL = "__edu.vessels.flask.volumeMl"


def run_burette(L, start_ml, stop_ml):
    """Hold the tap until the flask has gained stop_ml, in two holds (a long hold runs faster)."""
    for upto in (stop_ml - 5, stop_ml):
        if L.js(f"() => {VOL}") < start_ml + upto:
            L.hold_until("tap", None, f"() => {VOL} >= {start_ml + upto}", f"burette running to {upto:.1f} cm³", 90)


def drops(L, cond, what, limit=80):
    n = 0
    while not L.js(cond):
        check(n < limit, f"{what}: not reached after {n} drops")
        v = L.js(f"() => {VOL}")
        L.tap("tap")
        L.until(f"(v) => {VOL} > v", "drop landed", 15, v)
        n += 1
        L.frames(3)
    return n


def P_hotox(L):
    start(L, "hotox", "burette", "pipette25", "conical", "hotplate", "cyl10")
    L.stock("kmno4", "oxa", "h2so4b")
    L.settle()
    L.pick("kmno4")
    L.tap("tube")
    L.until("() => __t.evs('burette-fill').some((e) => e.detail.item === 'kmno4')", "burette filled", 10)
    if HAND:
        L.put_down()
    # pipette by hand
    L.tap("tool", "pipette25")
    L.tap("item", "oxa")
    L.until("() => __t.evs('pipette-fill').length", "pipette filled from the bottle", 10)
    L.tap("flask")
    L.until(f"() => {VOL} > 24.5", "pipette run in", 25)
    L.put_down()
    # cylinder: press and hold the bottle
    L.tap("tool", "cyl10")
    L.hold_until("item", "h2so4b", "() => /10\\.0 cm/.test(document.getElementById('hand-text').textContent)", "cylinder filled to 10 cm³", 20)
    L.until("() => __t.evs('cylinder-fill').length", "cylinder filled", 10)
    L.tap("flask")
    L.until(f"() => {VOL} > 34", "acid added", 25)
    L.put_down()
    record(L, "initial")
    t0 = L.js("() => __edu.vessels.flask.tempC")
    L.tap("hotplate")
    L.until("() => __edu.placeOf.flask === 'hotplate'", "flask on the hot plate", 10)
    L.until("(t) => __edu.vessels.flask.tempC > t + 0.3", "hot plate warms the flask", 60, t0)
    L.js("() => { __edu.vessels.flask.tempC = 68; }")  # skip the wait, not the step
    L.flag("hot")
    v0 = L.js(f"() => {VOL}")
    run_burette(L, v0, 24.0)
    warm = "() => { if (__edu.vessels.flask.tempC < 62) __edu.vessels.flask.tempC = 68; }"
    L.js(warm)
    # the last reaction is slow: give each drop time before adding the next
    n = 0
    while not L.js("() => !!__edu.task.flags.mnEnd"):
        check(n < 60, f"no permanganate end point, {L.js('() => __edu.vessels.flask.species')}")
        v = L.js(f"() => {VOL}")
        L.tap("tap")
        L.until(f"(v) => {VOL} > v", "drop landed", 15, v)
        n += 1
        L.js(warm)
        L.frames(5)
    record(L, "final")
    return L.complete() + f", titre {L.js('() => __t.evs(`titre`).pop().detail.titre'):.2f}, {n} drops"


def P_std(L):
    start(L, "std", "balance", "volflask")
    L.stock("oxs")
    L.settle()
    L.tap("station", "balance")
    L.until("() => __t.evs('tare').length", "balance tared", 10)
    # Spatula loads are random (0.315 g give or take a quarter), so about 1 weighing in 14 steps right over
    # 3.00-3.30 g. The page is opened with a fixed seed (see main), which makes the loads the same every run.
    L.pick("oxs")
    ok = False
    for i in range(12):
        L.tap("station", "balance")
        L.until("(n) => __t.evs('weigh').length > n", "spatula added", 10, i)
        m = float(L.js("() => __t.evs('weigh').pop().detail.reading").split()[0])
        if 3.0 <= m <= 3.3:
            ok = True
            break
    check(ok, f"mass {m} g")
    L.put_down()
    L.tap("station", "balance")
    L.tap("station", "volflask")
    L.until("() => __t.evs('transfer-solid').length", "solid tipped in", 10)
    L.pick("water")
    gap = "(__edu.set.flaskTrueCm3 - __edu.volVessel.volumeMl)"
    L.hold_until("station", "volflask", f"() => {gap} < 0.4", "water up the neck", 150)
    while L.js(f"() => {gap}") > 0.05:
        v = L.js("() => __edu.volVessel.volumeMl")
        L.hold_until("station", "volflask", f"() => __edu.volVessel.volumeMl > {v}", "last drops of water", 20)
    L.put_down()
    L.tap("station", "volflask")
    L.until("() => __t.evs('volflask-mix').length", "mixed", 10)
    return L.complete() + f", {m:.2f} g"


def P_tit(L):
    L.ppe()
    L.kit("beaker250", "burette", "pipette25", "conical", "tile", "washbottle")
    L.choose("tit")
    act_open = lambda: L.open_card("titration")

    def act(*ids):
        act_open()
        for i in ids:
            L.p.click(f"#tit-actions [data-tit-action={i}]", force=HAND)  # the card redraws its buttons, which a slow machine never sees at rest
    act("read", "inspect", "clamp", "stopcock", "rinse-burette", "fill", "bubbles")
    check(L.js("() => __edu.titration.burette.filled && __edu.titration.burette.bubblesCleared"), "burette not ready")
    # A button that has not changed must not be replaced while the readings beside it change: its click would be lost.
    act_open()
    same = L.js("""() => new Promise((ok) => { const b = document.querySelector('#tit-actions button'), v = __edu.vessels.flask; let n = 0;
        const f = () => { v.tempC += 0.7; if (++n < 12) return setTimeout(f, 120); v.tempC -= 8.4; ok(!b || b.isConnected); }; f(); })""")
    check(same, "the card replaced a button that had not changed")
    out = []
    for trial in range(3):
        if trial:
            # empty the flask, refill the burette by hand
            L.clear_ui()
            L.p.click("#readout")
            L.p.click("#reset")
            L.clear_ui()
            L.pick("naoh01")
            k = L.count("burette-fill")
            L.tap("tube")
            L.until("(n) => __t.evs('burette-fill').length > n", "burette refilled", 10, k)
            if HAND:
                L.put_down()
        L.clear_ui()
        record(L, "initial")
        if trial == 0:
            act("filler", "rinse-pipette")
        act("pipette", "indicator", "indicator")
        L.clear_ui()
        L.until(f"() => {VOL} > 24.5", "acid in flask", 10)
        v0 = L.js(f"() => {VOL}")
        run_burette(L, v0, 24.2)
        drops(L, "() => __edu.titration.endpointSeen", "phenolphthalein end point")
        act("wait", "confirm")
        L.clear_ui()
        record(L, "final")
        out.append(L.js("() => __t.evs('titre').pop().detail.titre"))
    act_open()
    L.until("() => __edu.titration.stage() === 'H'", f"three titrations accepted (titres {out})", 10)
    avg = sum(out[1:]) / 2
    L.p.fill("#tit-avg", f"{avg:.3f}")
    L.p.fill("#tit-hcl", f"{0.1 * avg / 25:.4f}")
    L.p.click("#tit-check")
    L.p.click("#tit-finish")
    return L.complete() + ", titres " + " ".join(f"{x:.2f}" for x in out)


# ------------------------------------------------------------------ workstation features
ISLAND = "() => __lab.benches.list.find((b) => b.kind === 'island').id"
WALL = "() => __lab.benches.list.find((b) => b.kind !== 'island').id"


def W1(L):
    L.walk()
    yaw = L.js("() => __lab.walker.yaw")
    for want in (True, False):
        L.p.keyboard.press("Tab")
        check(L.js("() => document.body.classList.contains('backpack')") == want, "Tab does not toggle the backpack")
    for key, sign in (("s", 1), ("w", -1), ("d", 1), ("a", -1)):
        if key == "s":
            L.stand(0, -3.2); L.js("() => { __lab.walker.yaw = 0; }")
        a = L.js("() => [__lab.walker.x, __lab.walker.z]")
        L.p.keyboard.down(key)
        L.until("([a]) => Math.hypot(__lab.walker.x - a[0], __lab.walker.z - a[1]) > 0.15", f"{key.upper()} walks", 15, [a])
        L.p.keyboard.up(key)
        b = L.js("() => [__lab.walker.x, __lab.walker.z]")
        d = (b[1] - a[1]) if key in "sw" else (b[0] - a[0])
        check(d * sign > 0.1, f"{key.upper()} went the wrong way: {a} -> {b}")
    # drag to look round
    y0 = L.js("() => __lab.walker.yaw")
    L.drag((500, 300), (620, 300))
    L.until("(y) => Math.abs(__lab.walker.yaw - y) > 0.05", "drag turns the head", 10, y0)
    L.js("() => { if (document.pointerLockElement) document.exitPointerLock(); }")
    L.until("() => !document.pointerLockElement", "mouse freed", 5)
    # stockroom bottle: E takes, F inspects
    L.go("stockroom")
    L.until("() => __lab.walker.room === 'stockroom' && !__lab.walker.gliding", "walked to the stockroom", 90)
    L.js("() => { const a = __lab.world.approach.get('kmno4'); __lab.walker.x = a.x; __lab.walker.z = a.z; }")
    L.aim("stockId", "kmno4", "stock-kmno4")
    L.p.keyboard.press("f")
    L.until("() => !document.getElementById('hud-card').hidden && /permanganate/i.test(document.getElementById('hud-card').textContent)", "F opens the bottle's card", 10)
    L.p.keyboard.press("e")
    L.until("() => __t.evs('fetch-stock').some((e) => e.detail.item === 'kmno4')", "E takes the bottle", 10)
    check(L.js("() => document.getElementById('hud-card').hidden"), "card still open after taking")
    # equipment store
    L.go("store")
    L.until("() => __lab.walker.room === 'store' && !__lab.walker.gliding", "walked to the store", 120)
    L.js("() => { const a = __lab.world.approach.get('beaker250'); __lab.walker.x = a.x; __lab.walker.z = a.z; }")
    L.aim("apparatusId", "beaker250", "apparatus-beaker250")
    L.p.keyboard.press("e")
    L.until("() => __t.evs('take-apparatus').some((e) => e.detail.item === 'beaker250')", "E takes the beaker", 10)
    # back to the bench, Q stands up
    L.go("bench")
    L.until("() => __lab.mode === 'bench'", "back at the bench", 120)
    L.p.keyboard.press("q")
    L.until("() => __lab.mode === 'walk'", "Q stands up", 10)
    return "WASD, drag look, F inspect, E takes bottle and beaker, Q stands up"


def carry(L, unit, dest):
    L.aim("unit", unit, f"unit-{unit}")
    L.p.keyboard.press("e")
    L.until("(u) => __lab.whereIs(u) === 'In your hands'", f"E picks up {unit}", 10, unit)
    L.aim_bench(dest, "carry-set-")
    L.p.keyboard.press("e")
    L.until("(u) => __lab.whereIs(u) !== 'In your hands'", f"E sets {unit} down", 10, unit)
    return L.js("(u) => __lab.whereIs(u)", unit)


def W2(L):
    L.kit("hotplate", "beaker250")
    isl = L.js(ISLAND)
    a = L.js("() => [__lab.whereIs('hotplate'), __lab.whereIs('beaker')]")
    L.walk()
    b = carry(L, "hotplate", isl)
    check(b != a[0], f"hot plate still {b}")
    w = L.js(WALL)
    L.js("(w) => { const s = __lab.benches.get(w).stand; __lab.walker.x = s.x; __lab.walker.z = s.z; }", w)
    c = carry(L, "beaker", isl)
    check(c != a[1], f"beaker still {c}")
    return f"hot plate {a[0]} -> {b}; beaker {a[1]} -> {c}"


def W3(L):
    isl, wall = L.js(ISLAND), L.js(WALL)
    seen = []
    for ws in (isl, wall):
        L.walk()
        L.aim_bench(ws, f"ws-{ws}$")
        L.p.keyboard.press("e")
        L.until("(w) => __lab.mode === 'bench' && __lab.benches.active === w", f"working at {ws}", 60, ws)
        L.settle()
        t = L.js("() => document.getElementById('hud-ws-text').textContent")
        check(L.js("(w) => __lab.benches.get(w).name", ws) in t, f"HUD says {t}")
        seen.append(t.split(": ")[-1])
    return " -> ".join(seen)


def to_island(L):
    isl = L.js(ISLAND)
    L.js("(w) => __lab.goToWorkstation(w)", isl)
    L.until("(w) => __lab.mode === 'bench' && __lab.benches.active === w", "at the island", 90, isl)
    L.settle()


def beaker_xz(L):
    return L.js("() => { const p = __lab.unitRest('beaker'); const l = __lab.local(p); return [l.x, l.z]; }")


def move_beaker(L):
    """Drag the beaker to a free place on the bench: try a few, as a hand would."""
    a = beaker_xz(L)
    for dx, dz in ((0.9, 0.2), (-0.9, 0.2), (0.7, 0.5), (-0.7, 0.5), (1.5, 0.3), (-1.5, 0.3), (0, 0.6)):
        q = L.js("""([x, z]) => { const s = __lab.benches.activeDef.surface;
            if (x < s.minX + .5 || x > s.maxX - .5 || z < s.minZ + .5 || z > s.maxZ - .5) return null;
            const q = __t.toScreen(__lab.root.localToWorld(__lab.rootOf({ x, z }, 0))); return __t.onCanvas(q.x, q.y) ? q : null; }""", [a[0] + dx, a[1] + dz])
        if not q:
            continue
        L.settle()
        L.drag(L.at("beaker"), (q["x"], q["y"]))
        L.settle(); L.frames(8)
        b = beaker_xz(L)
        if math.dist(a, b) > 0.3:
            return b
    raise Fail(f"beaker could not be moved from {a}")


def W4(L):
    L.ppe()
    to_island(L)
    L.kit("beaker250")
    L.stock("diwater")
    L.settle()
    b = move_beaker(L)
    L.p.click("#hud-tidy")
    r = L.until("() => { const e = __t.evs('tidy').pop(); return e && e.detail; }", "tidy ran", 10)
    L.frames(10)
    c = beaker_xz(L)
    check(r["moved"] >= 1 and math.dist(b, c) > 0.1, f"empty beaker not tidied: {b} -> {c}, {r}")
    L.until("() => !__lab.tidyTweens.length", "tidy finished", 15)
    L.settle()
    L.pour("diwater", "enter")
    L.put_down()
    L.settle()
    b = move_beaker(L)
    n = L.count("tidy")
    L.p.click("#hud-tidy")
    r = L.until("(n) => __t.evs('tidy').length > n && __t.evs('tidy').pop().detail", "second tidy ran", 10, n)
    check("beaker" in r["inUse"], f"beaker with water not listed as in use: {r}")
    L.p.click("#hud-card >> text=Leave them")
    L.frames(8)
    d = beaker_xz(L)
    check(math.dist(b, d) < 0.02, f"beaker holding water was moved: {b} -> {d}")
    check(L.js("() => __edu.vessels.beaker.volumeMl") > 19, "water lost")
    return "empty beaker tidied; beaker holding 20 cm³ left alone"


def W5(L):
    L.ppe()
    L.kit("beaker250")
    k = L.p.keyboard
    inv = "() => !document.getElementById('inventory').hidden"
    rot = "() => __lab.bottles.get('hcl').rotation.y"
    vol = "() => __edu.vessels.beaker.volumeMl"
    k.press("i"); L.until(inv, "I opens the inventory", 5)
    time.sleep(0.3)
    L.js("() => document.activeElement.blur()")
    k.press("i"); check(not L.js(inv), "I did not close the inventory")
    k.press("i"); L.until(inv, "I reopens the inventory", 5)
    k.press("Escape"); check(not L.js(inv), "Escape did not close the inventory")
    L.js("() => document.activeElement && document.activeElement.blur()")
    L.js("() => __edu.select('hcl')") if HAND else L.pick("hcl")  # these keys act on a selected bottle
    r0 = L.js(rot); k.press("]"); r1 = L.js(rot); k.press("["); k.press("["); r2 = L.js(rot)
    check(abs(r1 - r0 - math.pi / 12) < 1e-3, f"] turned {r1 - r0}")
    check(abs(r2 - r0 + math.pi / 12) < 1e-3, f"[ turned {r2 - r1}")
    L.settle()
    c0 = L.js("() => __t.cam()")
    k.press("f"); L.frames(3); L.settle()
    c1 = L.js("() => __t.cam()")
    check(math.dist(c0[:3], c1[:3]) > 0.2, "F did not focus the bottle")
    k.press("Enter"); L.until(vol.replace("volumeMl", "volumeMl > 9"), "Enter adds the reagent", 20)
    L.settle()
    k.press("Control+z"); L.until(vol.replace("volumeMl", "volumeMl === 0"), "Ctrl+Z undoes it", 5)
    # typing in the notebook must not drive the lab
    k.press("Enter"); L.until(vol.replace("volumeMl", "volumeMl > 9"), "second pour", 20); L.settle()
    L.open_card("notebook")
    L.p.click("#nb")
    st = "() => [__lab.bottles.get('hcl').rotation.y, __edu.vessels.beaker.volumeMl, !document.getElementById('inventory').hidden, __lab.mode, __lab.selectedId, __t.evs('pour').length, __t.evs('undo').length, ...__t.cam()].join()"
    s0 = L.js(st)
    k.type("if[q]we")
    k.press("Enter"); k.press("Control+z"); L.frames(6)
    k.type("fi]")
    L.frames(6)
    check(L.js(st) == s0, f"typing in the notebook drove the lab: {s0} -> {L.js(st)}")
    check(L.js("() => document.getElementById('nb').value.length") >= 3, "typing did not reach the notebook")
    k.press("Escape")
    L.until("() => document.getElementById('panel').hidden", "Escape closes the card", 5)
    L.js("() => document.activeElement && document.activeElement.blur()")
    check(L.js("() => __lab.selectedId") == "hcl", "bottle put down too early")
    k.press("Escape"); L.until("() => __lab.selectedId === null", "Escape puts the bottle down", 5)
    return "I, Esc, [ ], F, Enter, Ctrl+Z; notebook typing isolated"


def W6(L):
    L.kit("beaker250")
    L.p.click("#lb-inventory")
    L.until("() => !document.getElementById('inventory').hidden", "drawer open", 5)
    q = L.js("""() => { for (let y = 150; y < 560; y += 30) for (let x = 60; x < 960; x += 30)
        if (__t.onCanvas(x, y) && !__lab.pick({ clientX: x, clientY: y, x, y })) return [x, y]; return null; }""")
    check(q, "no bare canvas beside the drawer")
    L.p.mouse.click(*q)
    L.until("() => document.getElementById('inventory').hidden", "click on the canvas closes the drawer", 5)
    L.settle()
    L.pick("hcl")
    pos = L.js("() => __t.cam()")
    n = 0
    for cam in ("room", "glassware", "overhead", "selected", "bench"):
        L.p.click(f"[data-cam={cam}]")
        L.until("(a) => Math.hypot(...__t.cam().map((v, i) => v - a[i])) > 0.1", f"camera moves for {cam}", 10, pos)
        L.settle(); L.frames(4)
        pos = L.js("() => __t.cam()")
        check(L.js("(c) => document.querySelector(`[data-cam=${c}]`).classList.contains('on')", cam), f"{cam} not marked on")
        n += 1
    return f"drawer closes on outside click; {n} camera presets move"


def W7(L):
    L.walk()
    L.go("instruments")
    L.until("() => __lab.walker.room === 'instruments' && !__lab.walker.gliding", "walked to the instrument room", 120)
    L.js("() => { const a = __lab.world.approach.get('analyser:hplc'); __lab.walker.x = a.x; __lab.walker.z = a.z; }")
    L.aim("analyser", "hplc", "an-hplc")
    L.p.keyboard.press("e")
    L.until("() => !document.getElementById('hud-card').hidden && __t.evs('analyser-open').length", "analyser card", 10)
    L.p.click("#hud-card >> text=Run simulation")
    L.until("() => /Result/.test(document.getElementById('an-out').textContent)", "analyser result", 60)
    return "HPLC opened with E and run to a result"


def W8(L):
    """Dropped glass lands whole, with what it held: there is no impact model, and the learner is told so."""
    L.ppe()
    L.kit("beaker250")
    L.pour("water", "enter")
    L.put_down()
    L.settle()
    edge = L.js("""() => { const s = __lab.benches.activeDef.surface;
        for (const x of [0.6, 1.2, -0.6, 0, 1.8, -1.2]) for (const d of [0.35, 0.6, 0.2, 0.9]) {
          const q = __t.toScreen(__lab.root.localToWorld(__lab.rootOf({ x, z: s.maxZ + d }, 0)));
          if (q.y < 632 && __t.onCanvas(q.x, q.y)) return [q.x, q.y]; } return null; }""")
    check(edge, "no canvas pixel past the bench edge")
    held = "() => JSON.stringify([__edu.vessels.beaker.volumeMl, __edu.vessels.beaker.species])"
    before, slips = L.js(held), L.js("() => __edu.recorder.context().safetySlips")
    L.drag(L.at("beaker"), edge)
    ev = L.until("() => { const e = __t.evs('glass-dropped').pop(); return e && e.detail; }", "beaker lands", 40)
    check(ev["broke"] is False and ev["shows"] == "not-modelled" and ev["volumeMl"] > 19, f"event {ev}")
    check(not L.js("() => __t.evs('glass-broken').length"), "it was said to have broken")
    check(L.js(held) == before, f"it lost something: {before} -> {L.js(held)}")
    check(L.js("() => __edu.recorder.context().safetySlips") == slips + 1, "not one slip")
    check(L.js("() => __edu.green.wasteMl") == 0, "a spill was counted")
    check(L.js("() => __edu.fallen.has('beaker') && !!__lab.fallen.get('beaker')"), "it is not on the floor")
    L.settle()
    tag = """() => { const g = __lab.fallen.get('beaker'); let out = null; g.updateMatrixWorld(true);
        for (const m of g.children) { if (!m.isSprite) continue; const q = __t.toScreen(m.getWorldPosition(m.position.clone()));
          if (q.z <= 1 && __t.onCanvas(q.x, q.y)) out = [q.x, q.y]; } return out; }"""
    q = None
    for view in ("bench", "room", "overhead"):
        L.p.click(f"[data-cam={view}]"); L.frames(2); L.settle(); L.frames(4)
        q = L.js(tag)
        if q:
            break
    check(q, "no tag visible to tap")
    L.p.mouse.click(*q)
    L.until("() => __t.evs('glass-picked-up').length && !__edu.fallen.has('beaker')", "picked up", 10)
    check(L.js(held) == before, "it lost something when it was picked up")
    L.p.click("[data-cam=bench]"); L.frames(2); L.settle()
    L.at("beaker")
    L.pour("water", "enter")
    check(L.js("() => __edu.vessels.beaker.volumeMl") > 39, "the beaker cannot be used again")
    # put it away and collect it again through the inventory
    L.put_down()
    L.p.click("#lb-inventory"); L.p.click("[data-inv-tab=equipment]")
    row = "#inventory .inv-row[data-id=beaker250] "
    L.p.click(row + "[data-inv-act=return]")
    L.until("() => __t.evs('return-apparatus').length", "beaker returned", 5)
    L.p.click(row + "[data-inv-act=collect]")
    L.until("() => __t.evs('take-apparatus').length === 2", "beaker collected again", 5)
    L.p.click("#inv-x"); L.settle(); L.at("beaker")
    return f"fell whole with its {ev['volumeMl']} cm³, picked up from the {view} view, used, returned, collected again"


TESTS = [("P1 h2", P_h2), ("P2 co2", P_co2), ("P3 neut", P_neut), ("P4 ppt", P_ppt), ("P5 disp", P_disp), ("P6 carb", P_carb),
         ("P7 std", P_std), ("P8 hotox", P_hotox), ("P9 tit", P_tit),
         ("W1 walking", W1), ("W2 carry", W2), ("W3 workstation switch", W3), ("W4 tidy bench", W4), ("W5 keyboard", W5),
         ("W6 drawer and camera", W6), ("W7 instrument room", W7), ("W8 dropped glass", W8)]


def main():
    t0 = time.time()
    results, errors = [], {}

    def report(status, name, detail, secs=0.0):
        results.append({"name": name, "status": status, "detail": detail, "seconds": round(secs, 1)})
        print(f"{status} {name} — {detail} ({secs:.0f}s)", flush=True)

    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-background-networking"])
        for name, fn in TESTS:
            if ONLY and not any(o in name.split() for o in ONLY):
                continue
            t = time.time()
            L = None
            try:
                L = Lab(b, seed=1 if fn is P_std else None)
                status, detail = "PASS", fn(L)
            except Exception as e:
                status = "FAIL"
                detail = str(e).split("\n")[0][:400] if isinstance(e, Fail) else f"{type(e).__name__}: {str(e)[:300]}"
                if not isinstance(e, Fail):
                    traceback.print_exc()
                line = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename.endswith("practicals.py")]
                detail += f" [lines {line}]"
                if SHOTS and L:
                    try:
                        L.p.screenshot(path=os.path.join(HERE, f"fail-{PORT}-{name.split()[0]}.png"))
                    except Exception:
                        pass
            if L:
                if L.errors:
                    errors[name] = L.errors
                try:
                    L.close()
                except Exception:
                    pass
            report(status, name, detail, time.time() - t)
        b.close()
    if errors:
        report("FAIL", "W9 no page errors", json.dumps(errors)[:800])
    else:
        report("PASS", "W9 no page errors", f"none in {len(results)} tests")
    n = {s: sum(r["status"] == s for r in results) for s in ("PASS", "FAIL", "SKIP")}
    with open(OUT, "w") as f:
        json.dump({"base": BASE, "seconds": round(time.time() - t0, 1), "counts": n, "results": results}, f, indent=1, ensure_ascii=False)
    print(f"{n['PASS']} passed, {n['FAIL']} failed, {n['SKIP']} skipped in {time.time() - t0:.0f}s; {OUT}")
    sys.exit(1 if n["FAIL"] else 0)


if __name__ == "__main__":
    main()
