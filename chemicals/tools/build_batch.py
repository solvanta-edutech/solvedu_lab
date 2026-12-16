"""Build the EduLabs chemical inventory: JSON database, label textures and GLB container models.

Usage:  python3 build_batch.py   (writes into ../data, ../labels, ../models)
Needs:  pip install trimesh pillow numpy
"""
import json, math, os, sys
import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from inventory_data import BATCHES, CHEMICALS, H, P, SRC, SUPPLIER, PREPARED  # noqa: E402

# Outputs go to chemicals/build (git-ignored); sync_to_apps.py copies them into the web and Flutter apps.
for d in ("data", "build/labels", "build/models"):
    os.makedirs(os.path.join(ROOT, d), exist_ok=True)

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
COND = "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf"
f = lambda path, size: ImageFont.truetype(path, size)

K = 2                                 # label resolution multiplier (K=2 -> 4096 x 1280 px)
LABEL_W, LABEL_H = 2048 * K, 640 * K  # two panels: front | rear
WRAP_DEG = 340.0                      # label covers 340° of the circumference
SEGMENTS = 64                         # radial segments for revolved parts

# ----------------------------------------------------------------------------
# Labels (all layout numbers below are in 2048 x 640 "design units", scaled by K)
# ----------------------------------------------------------------------------
def F(path, size):
    return f(path, int(size * K))


def wrap(draw, text, font, width):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=font) <= width * K:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def text_block(draw, xy, text, font, width, fill="#111", gap=6):
    x, y = xy
    for line in wrap(draw, text, font, width):
        draw.text((x * K, y * K), line, font=font, fill=fill)
        y += font.size / K + gap
    return y


def T(d, xy, text, font, fill):
    d.text((xy[0] * K, xy[1] * K), text, font=font, fill=fill)


def R(d, box, fill):
    d.rectangle([v * K for v in box], fill=fill)


def make_label(c):
    img = Image.new("RGB", (LABEL_W, LABEL_H), "white")
    d = ImageDraw.Draw(img)
    ctr = c["container"]
    accent = ctr["cap_color"] if ctr["cap_color"].lower() not in ("#ffffff", "#f2f2f2", "#f5f5f0", "#1d1d1d", "#202020") else "#2b4a6b"
    g = c["ghs"]

    # ---- FRONT PANEL (design x 0..1023) ----------------------------------
    R(d, [0, 0, 1023, 64], accent)
    T(d, (28, 14), "EduLabs Reference Reagents", F(BOLD, 30), "white")
    T(d, (560, 22), "fictional educational supplier", F(FONT, 20), "white")
    y = 80
    name = c["label_name"]
    size = 58
    while d.textlength(name, font=F(BOLD, size)) > 760 * K and size > 36:
        size -= 2
    T(d, (28, y), name, F(BOLD, size), "#111")
    band = c.get("label_band")
    if band:  # concentration / grade band, right of the name
        bf = F(BOLD, 26)
        bw = d.textlength(band, font=bf) / K + 24
        R(d, [996 - bw, y + 8, 996, y + 50], "#111")
        T(d, (996 - bw + 12, y + 14), band, bf, "white")
    y += size + 16
    sub = f'{c["formula"]}   ·   {c["concentration"].split(" (")[0]}'
    size = 30
    while d.textlength(sub, font=F(BOLD, size)) > 960 * K and size > 20:
        size -= 1
    if d.textlength(sub, font=F(BOLD, size)) > 960 * K:
        sub = c["concentration"].split(" (")[0]
    T(d, (28, y), sub, F(BOLD, size), "#222")
    y += 44
    s = c["solute"]
    mw = f'   ·   M = {s["molecular_weight"]:.2f} g/mol ({s["formula"]})' if s.get("molecular_weight") else ""
    ids = f'CAS {s["cas_number"]}   ·   EC {s["ec_number"]}{mw}'
    size = 22
    while d.textlength(ids, font=F(FONT, size)) > 960 * K and size > 16:
        size -= 1
    T(d, (28, y), ids, F(FONT, size), "#333")
    y += 40
    d.line([28 * K, y * K, 996 * K, y * K], fill="#bbb", width=2 * K)
    y += 14

    px = 28
    # Up to three pictograms at full size; more shrink so the hazard text keeps its width.
    n_pic = len(g["pictograms"])
    ps = 150 if n_pic <= 3 else (118 if n_pic == 4 else 100)
    for code in g["pictograms"]:
        pic = Image.open(os.path.join(ROOT, "pictograms", f"{code}.png")).convert("RGBA").resize((ps * K, ps * K), Image.LANCZOS)
        img.paste(pic, (px * K, int(y * K)), pic)
        px += ps + 8
    if g["pictograms"]:
        has_signal = g["signal_word"] not in ("None", "", None)
        if has_signal:
            T(d, (px + 10, y + 4), g["signal_word"].upper(), F(BOLD, 44), "#b00020" if g["signal_word"] == "Danger" else "#111")
        ty = y + (62 if has_signal else 8)
        hs = F(FONT, 21 if len(g["hazard_statements"]) < 4 else 19)
        for hc in g["hazard_statements"]:
            ty = text_block(d, (px + 10, ty), f"{hc}  {H[hc]}", hs, 1000 - px - 30, gap=4)
        y = max(y + ps + 10, ty + 6)
    else:
        T(d, (28, y + 10), "No GHS hazard classification required", F(BOLD, 28), "#1b6e3a")
        y = text_block(d, (28, y + 52), "Handle with normal laboratory care. Read the information sheet before use.", F(FONT, 22), 960)
        y += 30
    R(d, [0, 640 - 70, 1023, 640], "#f1f3f5")
    if c["physical_state"] == "Solid":
        vol = ctr.get("pack_label") or {"CHEM-0004": "500 g", "CHEM-0011": "25 g roll", "CHEM-0012": "500 g"}.get(c["chemical_id"], "500 g")
    else:
        vol = f'{ctr["capacity_ml"]} mL'
    lot = f'LOT SIM-{c["chemical_id"][-4:]}-2612'
    T(d, (28, 640 - 58), vol, F(BOLD, 34 if len(vol) < 7 else 26), "#111")
    T(d, (200, 640 - 60), f'{lot}   ·   Prepared {PREPARED}', F(FONT, 20), "#333")
    T(d, (200, 640 - 32), f'Retest: {c["storage"]["retest"]}', F(FONT, 18), "#333")
    T(d, (1004 - d.textlength(c["chemical_id"], font=F(BOLD, 22)) / K, 640 - 58), c["chemical_id"], F(BOLD, 22), accent)

    # ---- REAR PANEL (design x 1024..2047) --------------------------------
    x0, w = 1024 + 26, 1024 - 52
    R(d, [1024, 0, 2047, 40], "#e9ecef")
    T(d, (x0, 8), f'{c["label_name"]}  –  precautions and first aid', F(BOLD, 22), "#111")
    # Shrink the rear text until it fits above the footer.
    for size in (19, 18, 17, 16, 15, 14):
        trial = Image.new("RGB", (8, 8)); td = ImageDraw.Draw(trial)
        yy = rear_text(td, c, x0, w, size, dry=True)
        if yy <= 640 - 52:
            break
    rear_text(d, c, x0, w, size, dry=False)
    R(d, [1024, 640 - 46, 2047, 640], "#fff4d6")
    T(d, (x0, 640 - 36), "EDUCATIONAL LABEL – simulated product, not a supplier label. Read the EduLabs information sheet.", F(BOLD, 17), "#6b4e00")
    d.line([1023 * K, 0, 1023 * K, LABEL_H], fill="#ddd", width=2 * K)
    out = os.path.join(ROOT, "build", "labels", f'LBL-{c["chemical_id"]}.png')
    img.save(out, optimize=True)
    return img


def rear_text(d, c, x0, w, size, dry):
    g = c["ghs"]
    small, sb = F(COND, size), F(BOLD, size)
    y = 52
    def blk(text, font=small):
        nonlocal y
        if dry:
            y += len(wrap(d, text, font, w)) * (font.size / K + 6)
        else:
            y = text_block(d, (x0, y), text, font, w, gap=6)
    def head(text, fill):
        nonlocal y
        if not dry:
            T(d, (x0, y), text, sb, fill)
        y += size + 6
    for pc in g["precautionary_statements"]:
        blk(f"{pc}  {P[pc]}")
    if g["precautionary_statements"]:
        y += 6
    fa = c["safety"]["first_aid"]
    if fa.get("eyes", "").lower() != "not applicable.":
        head("FIRST AID", "#b00020")
        for k in ("eyes", "skin", "ingestion"):
            blk(f"{k.capitalize()}: {fa[k]}")
        y += 6
    head("STORAGE", "#111"); blk(c["storage"]["environment"]); y += 6
    head("DISPOSAL", "#111"); blk(c["safety"]["disposal"])
    return y


# ----------------------------------------------------------------------------
# Geometry (millimetres -> metres at export)
# ----------------------------------------------------------------------------
def revolve(profile, segs=SEGMENTS, theta0=0.0, span=360.0, v_by_height=False, cap_top=False, cap_bottom=False):
    """profile: list of (r, y) bottom->top. Returns vertices, faces, uv."""
    prof = np.array(profile, float)
    n = len(prof)
    seglen = np.r_[0, np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))]
    vcoord = (prof[:, 1] - prof[0, 1]) / max(prof[-1, 1] - prof[0, 1], 1e-9) if v_by_height else seglen / max(seglen[-1], 1e-9)
    verts, uvs = [], []
    for j in range(segs + 1):
        t = math.radians(theta0 + span * j / segs)
        for i in range(n):
            r, y = prof[i]
            verts.append((r * math.sin(t), y, r * math.cos(t)))
            uvs.append((j / segs, vcoord[i]))
    faces = []
    for j in range(segs):
        for i in range(n - 1):
            a, b = j * n + i, (j + 1) * n + i
            faces += [(a, b, a + 1), (b, b + 1, a + 1)]
    verts, uvs = list(verts), list(uvs)
    for flag, idx in ((cap_bottom, 0), (cap_top, n - 1)):
        if flag:
            c = len(verts); verts.append((0, prof[idx][1], 0)); uvs.append((0.5, 0.5))
            for j in range(segs):
                a, b = j * n + idx, (j + 1) * n + idx
                faces.append((c, a, b) if idx == n - 1 else (c, b, a))
    return np.array(verts) / 1000.0, np.array(faces), np.array(uvs)


def mesh(profile, **kw):
    v, fcs, uv = revolve(profile, **kw)
    m = trimesh.Trimesh(vertices=v, faces=fcs, process=False)
    m.fix_normals() if kw.get("cap_top") or kw.get("cap_bottom") else None
    return m, uv


def mat(color, alpha=1.0, rough=0.5, metal=0.0, tex=None, name="m"):
    rgb = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)] if isinstance(color, str) else color
    return trimesh.visual.material.PBRMaterial(
        name=name, baseColorFactor=[*rgb, alpha], roughnessFactor=rough, metallicFactor=metal,
        alphaMode="BLEND" if alpha < 1 else "OPAQUE", doubleSided=alpha < 1, baseColorTexture=tex)


def textured(m, uv, material):
    m.visual = trimesh.visual.TextureVisuals(uv=uv, material=material)
    return m


def label_geometry(R, ys):
    """Label band size that keeps the texture's 3.2:1 aspect (text never stretched).
    Returns (height_mm, bottom_mm, wrap_deg, theta0_deg). On short bodies the wrap
    angle shrinks instead of squashing the label. Front panel stays centred on +Z."""
    aspect = LABEL_W / LABEL_H
    lh = 2 * math.pi * R * (WRAP_DEG / 360) / aspect
    wrap_deg = WRAP_DEG
    if lh > ys - 10:
        lh = ys - 10
        wrap_deg = lh * aspect / (2 * math.pi * R) * 360
    y0 = max(6.0, (ys - lh) / 2)
    return lh, y0, wrap_deg, -wrap_deg / 4


def body_profile(fam, dm):
    R = dm["body_diameter"] / 2; Ht = dm["height_with_cap"]; rn = dm["neck_outer_diameter"] / 2
    ch = dm["cap_height"]
    top = Ht - ch + 3                      # neck top hidden under cap
    if fam.startswith("CTR-GL"):
        neck_len, sh = 16, 0.2 * Ht
    elif fam.startswith("CTR-BR"):           # Boston round: short rounded shoulder, slim neck
        neck_len, sh = 12, 0.16 * Ht
    elif fam.startswith("CTR-HDPE-NM"):
        neck_len, sh = 14, 0.17 * Ht
    elif "-WM-" in fam:
        neck_len, sh = 8, 8
    elif fam == "CTR-LDPE-DROP-100":
        neck_len, sh = 6, 16
    elif fam.endswith("DROP-100"):           # glass dropper bottles (amber or clear)
        neck_len, sh = 10, 14
        top = Ht - 44 - ch + 3             # room for the rubber teat above the cap
    else:  # wash bottle
        neck_len, sh = 10, 22
        top = Ht - 46 - ch + 3             # delivery tube rises above the cap
    ys = top - neck_len - sh               # top of straight body
    prof = [(0, 0), (R - 4, 0), (R - 1.2, 0.8), (R, 4)]
    taper = 1.5 if fam == "CTR-WASH-500" else 0
    prof.append((R - taper, ys))
    for k in range(1, 9):                   # elliptical shoulder
        a = k / 8 * math.pi / 2
        prof.append((rn + (R - taper - rn) * math.cos(a), ys + sh * math.sin(a)))
    prof += [(rn, top)]
    return prof, R, ys, top


def build_model(c, label_img):
    ctr, dm, fam = c["container"], c["container"]["dims_mm"], c["container"]["family"]
    prof, R, ys, top = body_profile(fam, dm)
    scene = trimesh.Scene()
    m_ = ctr["material"].lower()
    if "amber" in m_:
        body_mat = mat("#8a4a12", 0.55, 0.08, name="amber_glass")
    elif "pet" in m_:
        body_mat = mat("#eef4f7", 0.2, 0.06, name="pet_clear")
    elif "glass" in m_:
        body_mat = mat("#e9f1f6", 0.22, 0.04, name="borosilicate_glass")
    elif "opaque" in ctr["transparency"].lower():
        body_mat = mat("#f7f7f4", 1.0, 0.55, name="hdpe_white")
    elif "hdpe" in m_:
        body_mat = mat("#f1f1ec", 0.78, 0.5, name="hdpe_natural")
    else:
        body_mat = mat("#f3f4f1", 0.55, 0.42, name="ldpe_natural")
    body, uv = mesh(prof, cap_bottom=False)
    scene.add_geometry(textured(body, uv, body_mat), node_name="body", geom_name="body")

    # contents
    fill_top = 3 + (ys - 3) * ctr["fill_fraction"]
    shape = ctr.get("content_shape", "powder" if c["physical_state"] == "Solid" else "liquid")
    if shape == "coil":       # magnesium ribbon roll: a stack of thin flat rings
        cmat = mat(ctr["content_color"], 1.0, 0.35, metal=0.9, name="metal_ribbon")
        for k in range(5):
            ring = trimesh.creation.annulus(r_min=(R - 14) / 1000, r_max=(R - 6) / 1000, height=0.6 / 1000, sections=48)
            ring.apply_translation([0, 0, (4 + k * 3.2) / 1000])
            ring.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
            ring.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(ring.vertices), 2)), material=cmat)
            scene.add_geometry(ring, geom_name=f"ribbon_{k}")
        cont = None
    elif shape == "chips":    # marble chips: a heap of irregular low-poly stones
        rng = np.random.default_rng(12)
        cmat = mat(ctr["content_color"], 1.0, 0.85, name="marble")
        placed = 0
        for layer in range(4):
            for k in range(9):
                a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(0, R - 12)
                chip = trimesh.creation.icosphere(subdivisions=0, radius=rng.uniform(5, 8) / 1000)
                chip.apply_scale(rng.uniform(0.7, 1.2, 3))
                chip.apply_translation([rr * math.cos(a) / 1000, (6 + layer * 9) / 1000, rr * math.sin(a) / 1000])
                chip.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(chip.vertices), 2)), material=cmat)
                scene.add_geometry(chip, geom_name=f"chip_{placed}"); placed += 1
        cont = None
    elif shape == "lumps_oil":  # sodium: a few rounded grey lumps covered by paraffin oil
        rng = np.random.default_rng(40)
        cmat = mat(ctr["content_color"], 1.0, 0.45, metal=0.6, name="sodium_lump")
        for k in range(7):
            a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(0, R - 16)
            lump = trimesh.creation.icosphere(subdivisions=1, radius=rng.uniform(7, 10) / 1000)
            lump.apply_scale([rng.uniform(0.9, 1.4), rng.uniform(0.6, 0.85), rng.uniform(0.9, 1.3)])
            lump.apply_translation([rr * math.cos(a) / 1000, (8 + (k // 4) * 10) / 1000, rr * math.sin(a) / 1000])
            lump.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(lump.vertices), 2)), material=cmat)
            scene.add_geometry(lump, geom_name=f"lump_{k}")
        cont, uv = mesh([(R - 1.6, 1.5), (R - 1.6, fill_top)], cap_top=True, cap_bottom=True)
        cmat = mat(ctr.get("oil_color", "#f3e7c2"), 0.35, 0.05, name="paraffin_oil")
    elif c["physical_state"] == "Solid":
        cp = [(0, 2), (R - 2.5, 2), (R - 2.5, fill_top)] + [((R - 2.5) * (1 - k / 6), fill_top + 5 * math.sin(k / 6 * math.pi / 2)) for k in range(1, 7)]
        cont, uv = mesh(cp, cap_bottom=True)
        cmat = mat(ctr["content_color"], 1.0, 0.95, name="powder")
    else:
        cont, uv = mesh([(R - 1.6, 1.5), (R - 1.6, fill_top)], cap_top=True, cap_bottom=True)
        cmat = mat(ctr["content_color"], ctr["content_opacity"], 0.05, name="liquid")
    if cont is not None:
        scene.add_geometry(textured(cont, uv, cmat), node_name="contents", geom_name="contents")

    # label band: up to 340° wrap; aspect matches the texture so text is never stretched
    lh, y0, wrap_deg, theta0 = label_geometry(R, ys)
    band, uv = mesh([(R + 0.3, y0), (R + 0.3, y0 + lh)], theta0=theta0, span=wrap_deg, v_by_height=True, segs=128)
    lmat = mat("#ffffff", 1.0, 0.7, tex=label_img, name=f'label_{c["chemical_id"]}')
    lmat.doubleSided = False
    scene.add_geometry(textured(band, uv, lmat), node_name="label", geom_name="label")

    # cap
    rc, ch = dm["cap_diameter"] / 2, dm["cap_height"]
    cy0 = top - 3
    if fam == "CTR-LDPE-DROP-100":
        capp = [(0, cy0), (rc, cy0), (rc, cy0 + ch * 0.45), (rc * 0.45, cy0 + ch), (0.01, cy0 + ch)]
    else:
        capp = [(0, cy0), (rc, cy0), (rc, cy0 + ch - 2), (rc - 2, cy0 + ch), (0.01, cy0 + ch)]
    cap, uv = mesh(capp, cap_bottom=True, cap_top=True)
    scene.add_geometry(textured(cap, uv, mat(ctr["cap_color"], 1.0, 0.45, name="pp_cap")), node_name="cap", geom_name="cap")

    if fam.endswith("DROP-100") and fam != "CTR-LDPE-DROP-100":  # rubber teat + glass pipette
        tb = cy0 + ch
        teat = [(0, tb), (7.5, tb)] + [(7.5 + 2 * math.sin(k / 10 * math.pi), tb + 4 + k * 3.2) for k in range(11)] + [(0.01, tb + 40)]
        t, uv = mesh(teat, cap_top=True)
        scene.add_geometry(textured(t, uv, mat(ctr.get("teat_color", "#151515"), 1.0, 0.8, name="rubber")), node_name="teat", geom_name="teat")
        pip, uv = mesh([(2.2, 6), (3.2, 14), (3.2, cy0)], cap_bottom=True)
        scene.add_geometry(textured(pip, uv, mat("#eaf2f6", 0.3, 0.05, name="pipette_glass")), node_name="pipette", geom_name="pipette")
    if fam == "CTR-WASH-500":              # bent delivery tube
        tube_mat = mat("#f3f4f1", 0.85, 0.4, name="ldpe_tube")
        pts = [(0, cy0 + ch, 0), (0, cy0 + ch + 30, 0), (6, cy0 + ch + 40, 0), (20, cy0 + ch + 42, 0), (70, cy0 + ch + 34, 0)]  # spout points +X
        for k, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
            seg = trimesh.creation.cylinder(radius=3.0 / 1000, segment=[np.array(a) / 1000, np.array(b) / 1000], sections=24)
            seg.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(seg.vertices), 2)), material=tube_mat)
            scene.add_geometry(seg, geom_name=f"tube_{k}")
        # dip tube inside the bottle
        dip = trimesh.creation.cylinder(radius=2.5 / 1000, segment=[np.array([0, 4, 0]) / 1000, np.array([0, cy0, 0]) / 1000], sections=20)
        dip.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(dip.vertices), 2)), material=tube_mat)
        scene.add_geometry(dip, geom_name="dip_tube")

    scene.metadata["extras"] = {"chemical_id": c["chemical_id"], "asset_id": ctr["asset_id"], "family": fam, "units": "metres"}
    out = os.path.join(ROOT, "build", "models", f'{ctr["asset_id"]}.glb')
    scene.export(out)
    tris = sum(len(g.faces) for g in scene.geometry.values())
    return out, tris, {"label_height_mm": round(lh, 1), "label_bottom_mm": round(y0, 1), "label_wrap_deg": round(wrap_deg, 1), "body_straight_top_mm": round(ys, 1)}


# ----------------------------------------------------------------------------
# JSON database
# ----------------------------------------------------------------------------
def record(c, tris, geo):
    g, ctr = c["ghs"], c["container"]
    glassy = "glass" in ctr["material"].lower()
    return {
        "chemical_id": c["chemical_id"],
        "batch": c.get("batch", "1"),
        "chemical_name": c["chemical_name"],
        "common_names": c["common_names"],
        "formula": c["formula"],
        "cas_number": c["solute"]["cas_number"],
        "ec_number": c["solute"]["ec_number"],
        "molecular_weight": c["solute"]["molecular_weight"],
        "molecular_weight_of": c["solute"]["formula"],
        "solvent": c.get("solvent"),
        "category": c["category"],
        "physical_state": c["physical_state"],
        "appearance": c["appearance"],
        "concentration": c["concentration"],
        "properties": c["properties"],
        "container": {
            "container_type": ctr["container_type"], "family": ctr["family"], "material": ctr["material"],
            "capacity_ml": ctr["capacity_ml"], "cap_type": ctr["cap_type"], "cap_color": ctr["cap_color"],
            "color": ctr["color"], "transparency": ctr["transparency"], "dimensions_mm": ctr["dims_mm"],
            "label_position": ctr["label_position"], "fill_fraction": ctr["fill_fraction"],
            "content_color": ctr["content_color"], "selection_reason": ctr["why"], "asset_id": ctr["asset_id"],
            "dimensions_basis": "EduLabs design values modelled on common products of this type; not a specific manufacturer drawing",
        },
        "label": {
            "label_id": f'LBL-{c["chemical_id"]}', "texture": f'labels/LBL-{c["chemical_id"]}.png',
            "label_type": "Educational adaptation (fictional supplier)", "supplier": SUPPLIER,
            "chemical_name": c["label_name"], "formula": c["formula"],
            "ghs_pictograms": g["pictograms"], "signal_word": g["signal_word"],
            "hazard_classes": g["hazard_classes"],
            "hazard_statements": [{"code": h, "text": H[h]} for h in g["hazard_statements"]],
            "precautionary_statements": [{"code": p, "text": P[p]} for p in g["precautionary_statements"]],
            "classification_basis": g["basis"],
            "lot_number": f'SIM-{c["chemical_id"][-4:]}-2612', "prepared": PREPARED, "retest": c["storage"]["retest"],
            "storage_information": c["storage"]["environment"],
        },
        "safety": c["safety"],
        "educational_usage": c["educational_usage"],
        "simulation": c["simulation"],
        "storage": c["storage"],
        "asset_3d": {
            "asset_id": ctr["asset_id"], "file": f'models/{ctr["asset_id"]}.glb', "format": "glTF 2.0 binary (GLB), metres, +Y up, label faces +Z",
            "nodes": ["body", "contents", "label", "cap"] + (["teat", "pipette"] if ctr["family"].endswith("DROP-100") and ctr["family"] != "CTR-LDPE-DROP-100" else []) + (["tube segments", "dip_tube"] if ctr["family"] == "CTR-WASH-500" else []),
            "triangles": tris,
            "label_texture_px": [LABEL_W, LABEL_H],
            "label_uv": "Band covers label_wrap_deg (≤340°) starting at −wrap/4 around +Y; u 0–0.5 = front panel (centred on +Z), u 0.5–1 = rear panel; v = height",
            "label_geometry_mm": geo,
            "realtime_material_hint": {
                "body": ({"three": "MeshPhysicalMaterial", "transmission": 1.0, "ior": 1.47 if "boro" in ctr["material"].lower() else 1.52, "roughness": 0.05, "thickness_mm": 2.5}
                         if glassy else {"three": "MeshStandardMaterial", "roughness": 0.5, "opacity": "see GLB alpha"}),
                "contents": "liquid: transmission 0.9–1.0 with attenuationColor = content_color; powder: rough opaque",
            },
        },
        "sources": [{"key": k, "url": SRC[k]} for k in c["sources"]],
    }


def main():
    records, report = [], []
    for c in CHEMICALS:
        lbl = make_label(c)
        path, tris, geo = build_model(c, lbl)
        records.append(record(c, tris, geo))
        report.append((c["chemical_id"], os.path.basename(path), tris, geo))
    db = {"schema_version": "1.2", "batches": BATCHES,
          "generated": "2026-12-08", "supplier_note": SUPPLIER,
          "label_texture": {"width": LABEL_W, "height": LABEL_H, "layout": "front panel | rear panel"},
          "chemicals": records}
    with open(os.path.join(ROOT, "data", "edulabs_chemicals.json"), "w", encoding="utf-8") as fh:
        json.dump(db, fh, ensure_ascii=False, indent=2)
    for r in report:
        print(*r)


if __name__ == "__main__":
    main()
