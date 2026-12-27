#!/usr/bin/env python3
"""Stage 2 browser checks: equipment keeps what it holds, spills and filter papers stay until they are cleared, undo brings
all of it back, and the lab can be carried on after the page has been closed.

    python3 materials.py http://localhost:PORT [--only 01,05]

After every test the ledger is audited (every atom is somewhere, and nothing is unexplained), and the session is saved,
played back and compared with the lab as it stands.
"""
import sys
import time
import traceback

sys.argv = [a for a in sys.argv]
ONLY_M = sys.argv[sys.argv.index("--only") + 1].split(",") if "--only" in sys.argv else None
if ONLY_M:
    i = sys.argv.index("--only")
    del sys.argv[i:i + 2]
from practicals import Fail, Lab, check, sync_playwright  # noqa: E402

LOAD = "(id) => { const l = __edu.materials.load(id); return l && { ml: l.ml, item: l.item && l.item.id, recorded: l.recorded, g: l.g }; }"
VOL = "(id) => __edu.vessels[id].volumeMl"


def sound(L, what=""):
    a = L.js("() => { const a = __edu.audit(); return { off: a.off.map((k) => k + ' ' + a.net[k]), odd: __edu.materials.ledger.places('unexplained') }; }")
    check(not a["off"] and not a["odd"], f"{what}: material is not accounted for: {a}")


def ml_in(L, id="beaker"):
    return L.js(VOL, id)


def fill_cylinder(L, item="hcl", tool="cyl25", ml=20):
    L.tap("tool", tool)
    L.hold_until("item", item, f"() => {{ const m = /([\\d.]+) cm³<\\/b> <span>Let go/.exec(document.getElementById('hand-text').innerHTML); return m && Number(m[1]) >= {ml}; }}", "cylinder filling")
    return L.until(LOAD, "cylinder filled", 10, tool)


def drop_strip(L):
    L.p.click("#hand-x")
    L.until("() => document.getElementById('hand').hidden", "put down", 5)


def m01_cylinder_keeps_its_contents(L):
    L.ppe(); L.kit("beaker250", "cyl25", "pipette25")
    had = fill_cylinder(L)
    drop_strip(L)
    check(L.js(LOAD, "cyl25") == had, "putting it down emptied it")
    L.tap("tool", "pipette25")                     # other things are done meanwhile
    drop_strip(L)
    L.p.click("[data-cam=room]"); L.frames(2); L.settle(); L.p.click("[data-cam=bench]"); L.frames(2); L.settle()
    check(L.js(LOAD, "cyl25") == had, "looking elsewhere, or using something else, changed it")
    L.tap("tool", "cyl25")
    check(had["recorded"] in L.p.inner_text("#hand-text"), f"its contents are not shown: {L.p.inner_text('#hand-text')}")
    L.tap("beaker")
    L.until(f"() => ({VOL})('beaker') > 1", "poured in", 25)
    v = L.js(VOL, "beaker")
    check(abs(v - had["ml"]) < 1e-9, f"{had['ml']} left it and {v} arrived")
    check(L.js(LOAD, "cyl25") is None, "it is still full")
    return f"{had['recorded']} cm³ kept while it stood on the bench, then poured in: {v:.3f}"


def m02_undo_fills_and_empties(L):
    L.ppe(); L.kit("beaker250", "cyl25")
    had = fill_cylinder(L)
    L.tap("beaker")
    L.until(f"() => ({VOL})('beaker') > 1", "poured in", 25); L.settle()
    L.js("() => document.activeElement && document.activeElement.blur()")
    L.p.keyboard.press("Control+z"); L.frames(3)
    check(L.js(VOL, "beaker") == 0 and L.js(LOAD, "cyl25") == had, f"undo: beaker {L.js(VOL, 'beaker')}, cylinder {L.js(LOAD, 'cyl25')}")
    sound(L, "after one undo")
    L.p.keyboard.press("Control+z"); L.frames(3)
    check(L.js(LOAD, "cyl25") is None, "the second undo did not empty the cylinder")
    check(not L.js("() => __edu.materials.ledger.entries.filter((e) => e.kind === 'act').length"), "something is still written down")
    return "poured, undone: back in the cylinder; undone again: back in the bottle"


def m03_pipette_from_the_volumetric_flask(L):
    L.ppe(); L.kit("volflask", "conical", "pipette25")
    L.js("""() => { const I = (i) => [...__lab.itemInfo.values()].find((x) => x.id === i); const v = __edu.vessels.volflask;
        __edu.bridge.add('volflask', I('na2co3')); __edu.bridge.addMeasured('volflask', I('water'), __edu.set.flaskTrueCm3); __lab.benchTap({ kind: 'station', id: 'volflask' }); }""")
    L.until("() => __t.evs('volflask-mix').length", "mixed", 5)
    v0 = L.js(VOL, "volflask")
    L.tap("tool", "pipette25"); L.tap("station", "volflask")
    had = L.until(LOAD, "pipette filled", 10, "pipette25")
    v1 = L.js(VOL, "volflask")
    check(abs(v0 - v1 - had["ml"]) < 1e-9, f"the flask went from {v0} to {v1} for {had['ml']} in the pipette")
    sound(L, "with the pipette full")
    drop_strip(L); L.tap("tool", "pipette25"); L.tap("flask")
    L.until(f"() => ({VOL})('flask') > 24", "run in", 25)
    check(abs(L.js(VOL, "flask") - had["ml"]) < 1e-9 and L.js(LOAD, "pipette25") is None, "not all of it arrived")
    return f"{had['ml']:.3f} cm³ left the flask when the pipette was filled, and reached the other one"


def m04_emptied_into_the_waste_and_the_sink(L):
    L.ppe(); L.kit("beaker250", "cyl25")
    out = []
    for to, item in (("waste", "cuso4"), ("sink", "water")):
        had = fill_cylinder(L, item)
        w0 = L.js("() => __edu.green.wasteMl")
        if to == "waste":
            L.p.click("[data-cam=room]"); L.frames(2); L.settle()
            x, y = L.js("""() => { const c = __t.centre(__lab.wasteCan), V = c.constructor;
                for (const dy of [0, 0.1, -0.1, 0.2]) for (const dx of [0, 0.08, -0.08]) { const q = __t.toScreen(new V(c.x + dx, c.y + dy, c.z)); if (__t.onCanvas(q.x, q.y) && __lab.pick({ x: q.x, y: q.y })?.userData.info === 'waste') return [q.x, q.y]; } return [0, 0]; }""")
            check(x, "no pixel of the waste container can be tapped")
        else:
            x, y = L.js("""() => { const x = __lab.benches.activeDef.layout.sink; const V = __lab.root.position.constructor;
                for (const dx of [0, 0.1, -0.1, 0.2, -0.2]) for (const dz of [0, 0.1, -0.1, 0.2, 0.3]) { const q = __t.toScreen(__lab.root.localToWorld(__lab.rootOf({ x: x.x + dx, z: x.z + dz }, 0)));
                  if (__t.onCanvas(q.x, q.y) && __lab.toolDrain(__lab.pick({ x: q.x, y: q.y }), { x: q.x, y: q.y }) === 'sink') return [q.x, q.y]; } return [0, 0]; }""")
            check(x, "no pixel of the sink can be tapped")
        L.p.mouse.click(x, y); L.frames(3)
        check(L.js(LOAD, "cyl25") is None, f"not emptied into the {to}")
        e = L.js("() => __t.evs('dispose').pop().detail")
        check(e["to"] == to and e["ok"] is True, f"{e}")
        check((L.js("() => __edu.green.wasteMl") - w0 > had["ml"] - 0.01) == (to == "waste"), "the waste count is wrong")
        drop_strip(L)
        out.append(f"{had['recorded']} of {item} to the {to}")
    return "; ".join(out)


def m05_filter_paper_stays(L):
    L.ppe(); L.kit("beaker250", "conical", "filtration")
    L.pour("cuso4", "enter"); L.pour("naoh", "enter"); L.put_down(); L.settle()
    L.until("() => (__edu.vessels.beaker.species['Cu(OH)2(s)'] ?? 0) > 1e-4", "a precipitate", 20)
    L.open_card("separation")
    L.p.select_option("#sep-into", "flask"); L.p.click("#sep-filter"); L.frames(3)
    on = L.js("() => { const p = __edu.materials.papers[0]; return p && __edu.materials.ledger.at(p.id)['Cu(OH)2(s)']; }")
    check(on and on > 1e-4, "the residue is not on the paper")
    check("copper" in L.p.inner_text("#sep-papers").lower() or "blue" in L.p.inner_text("#sep-papers").lower() or "cu" in L.p.inner_text("#sep-papers").lower(), L.p.inner_text("#sep-papers"))
    sound(L, "filtered")
    L.p.click("#sep-papers button"); L.frames(2)
    check(not L.js("() => __edu.materials.papers.length") and L.js("() => __edu.materials.ledger.at('drain:waste')['Cu(OH)2(s)']") == on, "it did not go to the waste")
    L.clear_ui(); L.js("() => document.activeElement && document.activeElement.blur()")
    L.p.keyboard.press("Control+z"); L.frames(3)
    check(L.js("() => __edu.materials.papers.length") == 1, "undo did not bring the paper back")
    return f"{on:.2e} mol of residue kept, thrown away, and brought back by undo"


def m06_a_spill_stays_until_it_is_wiped(L):
    L.ppe(); L.kit("beaker250", "conical")
    L.js("() => __edu.bridge.addMeasured('beaker', [...__lab.itemInfo.values()].find((x) => x.id === 'cuso4'), 245)"); L.frames(3)
    L.pour("cuso4", "enter"); L.put_down(); L.settle()
    s = L.js("() => __edu.materials.spills.map((x) => ({ ...x, ml: __edu.materials.volumeOf(x.id), drawn: !!__lab.spills.get(x.id) }))")
    check(len(s) == 1 and s[0]["beside"] == "beaker" and s[0]["ml"] > 1 and s[0]["drawn"], f"spills: {s}")
    where = L.js("() => __lab.standsAt('beaker')")
    check(abs(s[0]["x"] - where["x"]) < 0.06 and s[0]["ws"] == where["ws"], f"it lies at {s[0]}, and the beaker stands at {where}")
    sound(L, "spilt")
    q = L.js("""() => { const m = [...__lab.spills.values()][0]; const V = m.position.constructor;
        for (let a = 0; a < 6.3; a += 0.2) for (const r of [0.05, 0.15, 0.25]) { const q = __t.toScreen(m.localToWorld(new V(Math.cos(a) * r, 0, Math.sin(a) * r * 0.8)));
          if (__t.onCanvas(q.x, q.y) && !__lab.pick({ x: q.x, y: q.y }) && __lab.spillUnder({ x: q.x, y: q.y })) return [q.x, q.y]; } return null; }""")
    check(q, "no part of the puddle can be tapped")
    w = L.js("() => __edu.materials.ledger.at('drain:waste')['Cu2+'] ?? 0")
    L.p.mouse.click(*q); L.frames(3)
    check(not L.js("() => __edu.materials.spills.length") and not L.js("() => __lab.spills.size"), "still there")
    check(L.js("() => __edu.materials.ledger.at('drain:waste')['Cu2+']") > w, "it did not go to the waste")
    return f"{s[0]['ml']:.1f} cm³ lay beside the beaker until it was wiped up"


def m07_burette(L):
    L.ppe(); L.kit("burette", "conical")
    L.pick("naoh01"); L.tap("tube")
    L.until("() => __t.evs('burette-fill').length", "filled", 10)
    sound(L, "filled")
    if L.js("() => !!__lab.hand.thing"):
        L.put_down()
    L.hold_until("tap", None, f"() => ({VOL})('flask') > 3", "burette running")
    L.settle(); sound(L, "run")
    b = L.js("() => { const f = __edu.materials.ledger.at('instrument:burette'), v = __edu.vessels.flask.volumeMl; return [f['OH-'], v, __edu.set.burette.remainingCm3]; }")
    L.js("() => document.activeElement && document.activeElement.blur()")
    L.p.keyboard.press("Control+z"); L.frames(3)
    check(L.js(VOL, "flask") == 0, "undo left liquid in the flask")
    sound(L, "undone")
    return f"{b[1]:.2f} cm³ run in, {b[2]:.2f} left; undone in one step"


def m08_a_dropped_beaker_and_reset(L):
    L.ppe(); L.kit("beaker250", "cyl25")
    L.pour("water", "enter"); L.put_down(); L.settle()
    edge = L.js("""() => { const s = __lab.benches.activeDef.surface;
        for (const x of [0.6, 1.2, -0.6, 0, 1.8, -1.2]) for (const d of [0.35, 0.6, 0.2, 0.9]) {
          const q = __t.toScreen(__lab.root.localToWorld(__lab.rootOf({ x, z: s.maxZ + d }, 0)));
          if (q.y < 632 && __t.onCanvas(q.x, q.y)) return [q.x, q.y]; } return null; }""")
    L.drag(L.at("beaker"), edge)
    L.until("() => __edu.fallen.has('beaker')", "it fell", 40)
    L.until("() => __edu.materials.where('beaker')?.at === 'floor'", "the ledger knows where it lies", 5)
    sound(L, "on the floor")
    fill_cylinder(L, "naoh"); drop_strip(L)
    L.js("() => document.getElementById('reset-experiment').click()"); L.frames(5)
    left = L.js("() => [__edu.fallen.size, __edu.vessels.beaker.volumeMl, __edu.materials.loaded.length, __edu.materials.spills.length]")
    check(left == [0, 0, 0, 0], f"after a reset: {left}")
    check(L.js("() => __edu.materials.ledger.at('drain:waste')['OH-']") > 0, "what was in the cylinder is nowhere")
    return "lay on the floor with its water; a reset picked it up and sent everything to the waste"


def m09_carry_on_after_closing(L):
    L.ppe(); L.kit("beaker250", "conical", "cyl25", "hotplate", "filtration")
    L.pour("cuso4", "enter"); L.pour("naoh", "enter"); L.put_down(); L.settle()
    fill_cylinder(L, "hcl"); drop_strip(L)
    L.open_card("separation"); L.p.select_option("#sep-into", "flask"); L.p.click("#sep-filter"); L.clear_ui()
    L.pour("water", "enter"); L.put_down(); L.settle()
    look = """() => { const E = __edu, m = E.materials; const near = (x) => Number(x.toPrecision(6));
        return { load: m.load('cyl25').ml, papers: m.papers.length, on: near(m.ledger.at(m.papers[0].id)['Cu(OH)2(s)']), flask: near(E.vessels.flask.volumeMl), beaker: near(E.vessels.beaker.volumeMl),
          na: near(E.vessels.flask.species['Na+']), acts: m.ledger.entries.filter((e) => e.kind === 'act').length, slips: E.recorder.context().safetySlips, waste: near(E.green.wasteMl), events: E.recorder.events.length > 5,
          at: __lab.arrangement() }; }"""
    before = L.js(look)
    tick = L.js("() => __edu.session.clock.tick")
    L.js("() => window.dispatchEvent(new Event('pagehide'))")
    check(L.js("() => !!sessionStorage.getItem('edulabs-tab-lab') && !Object.keys(localStorage).some((k) => k.startsWith('edulabs-lab'))"), "it is not kept in this tab, and only there")
    L.p.reload(wait_until="load"); L.p.wait_for_function("window.__lab && window.__edu", timeout=90000); time.sleep(3)
    check("Is this your lab?" in L.p.inner_text("#hud-card"), "it does not ask whose it is")
    check(L.js("() => __edu.vessels.beaker.volumeMl") == 0, "it carried on without being asked")
    with L.p.expect_navigation(wait_until="load"):
        L.p.click("#hud-card >> text=It is mine: carry on")
    L.p.wait_for_function("window.__lab && window.__edu", timeout=90000); time.sleep(3)
    from practicals import HELPERS
    L.js(HELPERS)
    after = L.js(look)
    check(after == before, f"before {before}\nafter {after}")
    check(L.js("() => __edu.session.clock.tick") >= tick, "the clock went back")
    sound(L, "carried on")
    # and it is a working lab: the cylinder can still be poured
    L.tap("tool", "cyl25"); L.tap("beaker")
    L.until(f"(v) => ({VOL})('beaker') > v + 10", "poured in", 25, before["beaker"])
    return f"{before['acts']} entries, a full cylinder, a filter paper and two vessels, all as they were"


READY = "window.__lab && window.__edu"


def again(L):
    """The page has loaded again: wait for it, and put the test's helpers back."""
    from practicals import HELPERS
    L.p.wait_for_function(READY, timeout=90000); time.sleep(3); L.js(HELPERS)


def m10_two_learners_one_computer(L):
    """Ama keeps her lab; Kofi, next at the same computer, never meets it; Ama opens it with her name and code."""
    said = lambda: L.p.inner_text("#hud-card")
    L.ppe(); L.kit("beaker250"); L.pour("hcl", "enter"); L.put_down(); L.settle()
    L.js("() => { document.getElementById('nb').value = 'Ama wrote this'; }")
    ml = ml_in(L)
    check(ml > 1, "nothing was poured")
    L.js("() => document.getElementById('lab-keep').click()")
    L.p.click("#hud-card >> text=Keep it"); check("Write your name first" in said(), "it kept a lab for nobody")
    L.p.fill("#lab-name", "Ama Mensah"); L.p.click("#hud-card >> text=Keep it")
    code = L.p.inner_text("#hud-card .lab-code").strip()
    check(len(code) == 4, f"code {code!r}")
    L.p.click("#hud-card >> text=I have written it down")
    # she reloads: she is asked, by name, and nothing is opened yet
    L.p.reload(wait_until="load"); again(L)
    check("Are you Ama Mensah?" in said() and ml_in(L) == 0, said())
    # it is Kofi
    L.p.click("#hud-card >> text=I am not Ama Mensah")
    check(L.js("() => document.getElementById('nb').value") == "", "Kofi can read Ama's notes")
    L.ppe(); L.kit("beaker250"); L.pour("naoh", "enter"); L.put_down(); L.settle()
    L.js("() => window.dispatchEvent(new Event('pagehide'))")
    L.p.reload(wait_until="load"); again(L)
    check("Is this your lab?" in said() and "Ama" not in said(), f"Kofi is shown {said()!r}")
    L.p.click("#hud-card >> text=It is not mine: start my own")
    # a new page on this computer: that labs are kept here, not whose
    L.p.reload(wait_until="load"); again(L)
    check("Is your lab kept here?" in said() and "Ama" not in said(), said())
    L.p.click("#hud-card >> text=Open my lab")
    L.p.fill("#lab-name", "Ama Mensah"); L.p.fill("#lab-code", "ZZZZ"); L.p.click("#hud-card >> text=Open it")
    check("No lab is kept here" in said(), "a wrong code opened something")
    L.p.fill("#lab-code", code.lower())
    with L.p.expect_navigation(wait_until="load"):
        L.p.click("#hud-card >> text=Open it")
    again(L)
    check(abs(ml_in(L) - ml) < 1e-9, f"Ama's beaker had {ml}, and has {ml_in(L)}")
    check(L.js("() => __edu.vessels.beaker.species['Na+'] ?? 0") == 0, "Kofi's work is in Ama's beaker")
    check(L.js("() => document.getElementById('nb').value") == "Ama wrote this", "her notes")
    sound(L, "opened by its learner")
    return f"kept as Ama Mensah with code {code}; the next learner saw neither the lab nor the notes"


def m11_undo_of_clothing_heaters_and_places(L):
    """Putting on goggles, setting a heater, lighting the burner, moving things: each is a step, and each comes back."""
    L.kit("beaker250", "conical", "hotplate", "tripod", "bunsen", "waterbath"); L.frames(4)
    state = """() => { const E = __edu, c = E.session.controls.state(); return JSON.stringify([c['wearing:goggles'] ?? false, c.hotplate ?? 'off', c['bath:C'] ?? 65, c['burner:lit'] ?? false, c['on:beaker'] ?? 'bench',
        __lab.arrangement().map((o) => [o.id, o.ws, Math.round(o.x * 1000), Math.round(o.z * 1000), o.tier ?? null])]); }"""
    seen = """() => [document.querySelector('[data-ppe=goggles]').getAttribute('aria-pressed'), document.getElementById('hp-level').value, document.getElementById('bath-set').value, document.getElementById('burner').getAttribute('aria-pressed'), __lab.placeNow('beaker')]"""
    first, looked = L.js(state), L.js(seen)
    steps = [
        ("goggles", "() => document.querySelector('[data-ppe=goggles]').click()"),
        ("hot plate", "() => { const s = document.getElementById('hp-level'); s.value = 'high'; s.dispatchEvent(new Event('change')); }"),
        ("bath", "() => { const s = document.getElementById('bath-set'); s.value = '80'; s.dispatchEvent(new Event('change')); }"),
        ("burner", "() => document.getElementById('burner').click()"),
        ("onto the hot plate", "() => document.querySelector('.place-row [data-place=hotplate]').click()"),
        ("back to the bench", "() => document.querySelector('.place-row [data-place=bench]').click()"),
        ("the same again", "() => document.querySelector('.place-row [data-place=bench]').click()"),
    ]
    was = [first]
    for name, do in steps:
        L.js(do); L.frames(2)
        now = L.js(state)
        check((now != was[-1]) == (name != "the same again"), f"{name}: {now}")
        if now != was[-1]: was.append(now)
    # carried by hand to another place on the bench
    L.js("""() => { const l = __lab, b = l.arrangement().find((o) => o.id === 'bath'); __edu.session.materials.put('kit:bath', { at: 'bench', ws: b.ws, x: b.x, z: b.z });
        l.moveUnitTo('bath', b.ws, { x: b.x + 0.05, z: b.z }, true); l.onKitMoved('bath', { x: 0, z: 0 }); }"""); L.frames(2)
    check(L.js(state) != was[-1], "the bath did not move"); was.append(L.js(state))
    slips = L.js("() => __edu.recorder.context().safetySlips")
    for want in reversed(was[:-1]):
        L.js("() => document.getElementById('undo').click()"); L.frames(3)
        check(L.js(state) == want, f"undone to {L.js(state)}\nwanted {want}")
    check(L.js(seen) == looked, f"it shows {L.js(seen)}, not {looked}")
    check(L.js("() => document.getElementById('undo').disabled"), "there were more steps than changes")
    check(L.js("() => __edu.recorder.context().safetySlips") == slips, "undo changed the safety record")
    r = L.js("() => __edu.replayDifferences()")
    check(r == [], f"played back, it differs: {r}")
    return f"{len(was) - 1} changes, each undone by itself"


def m12_an_indicator_colours_by_how_much_there_is(L):
    """Pink alkali poured into the flask; new alkali in the same beaker is not pink. Undo and carrying on keep it so."""
    seen = """() => { const l = __lab, c = l.liquid.material.color, r = document.body.innerText; return { rgb: [c.r, c.g, c.b],
        drops: ['beaker', 'flask'].map((id) => (__edu.vessels[id].indicatorDrops.phenolphthalein ?? 0) + (__edu.vessels[id].film?.drops?.phenolphthalein ?? 0)), ml: __edu.vessels.beaker.volumeMl }; }"""
    def look():
        L.settle(); time.sleep(3)  # the colour on the screen fades over
        return L.js(seen)
    red = lambda s: s["rgb"][0] - s["rgb"][1]  # how far from grey towards pink
    L.ppe(); L.kit("beaker250", "conical")
    L.pour("naoh", "enter"); L.pour("phth", "enter"); L.put_down()
    pink = look(); check(red(pink) > 0.3 and pink["drops"][0] == 3, f"the first is not pink: {pink}")
    L.js("() => { const s = __edu.session, p = __edu.bridge.pour('beaker', 'flask', 1000); if (!p.ok) throw new Error(p.message); }")
    check(abs(sum(L.js(seen)["drops"]) - 3) < 1e-9, "drops were lost in the pour")
    L.pour("naoh", "enter"); L.put_down()
    new = look()
    check(new["ml"] > 1 and red(new) < 0.05, f"new alkali in used glass is coloured {new}")
    check(0 < new["drops"][0] < 0.02 and abs(sum(new["drops"]) - 3) < 1e-9, f"drops {new['drops']}")
    L.js("() => document.getElementById('undo').click()"); L.settle()
    check(L.js(seen)["ml"] == 0 and abs(sum(L.js(seen)["drops"]) - 3) < 1e-9, "undo did not leave the film")
    L.pour("naoh", "enter"); L.put_down(); before = look()
    L.js("() => window.dispatchEvent(new Event('pagehide'))")
    L.p.reload(wait_until="load"); again(L)
    with L.p.expect_navigation(wait_until="load"):
        L.p.click("#hud-card >> text=It is mine: carry on")
    again(L)
    after = look()
    check(after["drops"] == before["drops"] and abs(red(after) - red(before)) < 0.01, f"carried on: {before} became {after}")
    check(L.js("() => __edu.replayDifferences()") == [], "it plays back otherwise")
    return f"pink {red(pink):.2f}, then {red(new):.3f} from {new['drops'][0]:.4f} of a drop"


TESTS = [m01_cylinder_keeps_its_contents, m02_undo_fills_and_empties, m03_pipette_from_the_volumetric_flask, m04_emptied_into_the_waste_and_the_sink, m05_filter_paper_stays,
         m06_a_spill_stays_until_it_is_wiped, m07_burette, m08_a_dropped_beaker_and_reset, m09_carry_on_after_closing, m10_two_learners_one_computer, m11_undo_of_clothing_heaters_and_places, m12_an_indicator_colours_by_how_much_there_is]


def main():
    bad = 0
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-background-networking"])
        for fn in TESTS:
            name = fn.__name__[1:].replace("_", " ", 1)
            if ONLY_M and name[:2] not in ONLY_M:
                continue
            t0, L = time.time(), None
            try:
                L = Lab(b, seed=7)
                said = fn(L)
                sound(L, "at the end")
                diff = L.js("() => __edu.replayDifferences()")
                check(diff == [], f"played back, it is different: {diff[:4]}")
                check(not L.errors, f"page errors: {L.errors}")
                print(f"PASS {name} — {said} ({time.time() - t0:.0f} s)", flush=True)
            except Exception as e:
                bad += 1
                lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename.endswith("materials.py")]
                print(f"FAIL {name} — {str(e)[:900] if isinstance(e, Fail) else type(e).__name__ + ': ' + str(e)[:300]} {lines} {L.errors if L else ''} ({time.time() - t0:.0f} s)", flush=True)
                if L:
                    try:
                        L.p.screenshot(path=f"/tmp/m_{name[:2]}.png")
                    except Exception:
                        pass
            if L:
                L.close()
        b.close()
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
