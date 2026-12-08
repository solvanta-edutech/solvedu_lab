"""Orthographic front / side / rear design references for each Batch 1 container.

Draws the revolved silhouette from the same profile as the GLB and projects the
real label texture onto the visible half of the cylinder, so text and
pictograms appear exactly as they will on the 3D model.
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from inventory_data import CHEMICALS  # noqa: E402
from build_batch import body_profile, label_geometry, LABEL_W, LABEL_H  # noqa: E402

S = 2.6                                   # pixels per mm
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
SMALL = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
os.makedirs(os.path.join(ROOT, "previews"), exist_ok=True)


def hex2rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def body_rgba(c):
    m, t = c["container"]["material"].lower(), c["container"]["transparency"].lower()
    if "amber" in m: return (150, 85, 25, 150)
    if "glass" in m: return (205, 222, 232, 70)
    if "opaque" in t: return (246, 246, 242, 255)
    if "hdpe" in m: return (238, 238, 232, 215)
    return (240, 242, 238, 160)


def view(c, rot_deg, label):
    ctr, dm, fam = c["container"], c["container"]["dims_mm"], c["container"]["family"]
    prof, R, ys, top = body_profile(fam, dm)
    Ht = dm["height_with_cap"]
    w, h = int((max(R, 50) * 2 + 60) * S), int((Ht + 40) * S)
    img = Image.new("RGBA", (w, h), (244, 246, 248, 255))
    cx, base = w / 2, h - 20 * S
    X = lambda r: cx + r * S
    Y = lambda y: base - y * S
    lay = Image.new("RGBA", img.size, (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    # body silhouette
    poly = [(X(r), Y(y)) for r, y in prof] + [(X(-r), Y(y)) for r, y in reversed(prof)]
    d.polygon(poly, fill=body_rgba(c), outline=(90, 105, 115, 255))
    # contents
    fill_top = 3 + (ys - 3) * ctr["fill_fraction"]
    cr = hex2rgb(ctr["content_color"])
    ca = 255 if c["physical_state"] == "Solid" else int(60 + 195 * ctr["content_opacity"])
    if "opaque" not in ctr["transparency"].lower():
        d.rectangle([X(-(R - 1.6)), Y(fill_top), X(R - 1.6), Y(1.5)], fill=(*cr, ca))
        d.line([X(-(R - 1.6)), Y(fill_top), X(R - 1.6), Y(fill_top)], fill=(70, 110, 140, 255), width=3)
    img = Image.alpha_composite(img, lay)
    # label projection
    lh, y0, wrap_deg, theta0 = label_geometry(R, ys)
    lab = np.asarray(label.convert("RGB"))
    px0, px1 = int(X(-R)), int(X(R))
    py0, py1 = int(Y(y0 + lh)), int(Y(y0))
    arr = np.array(img)
    for px in range(px0, px1):
        xr = (px - cx) / S / R
        if abs(xr) >= 1: continue
        theta = math.degrees(math.asin(xr)) + rot_deg          # angle on the bottle facing the viewer
        theta = (theta - theta0) % 360                        # degrees from the band start
        if theta > wrap_deg: continue                         # unlabelled part of the body
        u = theta / wrap_deg
        col = lab[:, min(int(u * LABEL_W), LABEL_W - 1)]
        shade = 0.78 + 0.22 * math.sqrt(1 - xr * xr)
        for py in range(py0, py1):
            v = (py - py0) / max(py1 - py0, 1)
            arr[py, px, :3] = (col[min(int(v * LABEL_H), LABEL_H - 1)] * shade).astype(np.uint8)
            arr[py, px, 3] = 255
    img = Image.fromarray(arr)
    d = ImageDraw.Draw(img)
    # cap
    rc, ch = dm["cap_diameter"] / 2, dm["cap_height"]; cy0 = top - 3
    capc = hex2rgb(ctr["cap_color"])
    if fam == "CTR-LDPE-DROP-100":
        d.polygon([(X(-rc), Y(cy0)), (X(rc), Y(cy0)), (X(rc), Y(cy0 + ch * .45)), (X(rc * .45), Y(cy0 + ch)), (X(-rc * .45), Y(cy0 + ch)), (X(-rc), Y(cy0 + ch * .45))], fill=capc, outline=(60, 60, 60))
    else:
        d.rounded_rectangle([X(-rc), Y(cy0 + ch), X(rc), Y(cy0)], radius=int(2 * S), fill=capc, outline=(60, 60, 60))
        for k in range(-int(rc) + 2, int(rc) - 1, 3):      # knurl lines
            d.line([X(k), Y(cy0 + ch - 2), X(k), Y(cy0 + 2)], fill=tuple(max(0, v - 25) for v in capc), width=1)
    if fam.endswith("DROP-100") and fam != "CTR-LDPE-DROP-100":
        tb = cy0 + ch
        tc = hex2rgb(ctr.get("teat_color", "#191919"))
        d.ellipse([X(-9.5), Y(tb + 40), X(9.5), Y(tb + 8)], fill=tc)
        d.rectangle([X(-7.5), Y(tb + 12), X(7.5), Y(tb)], fill=tc)
    if fam == "CTR-WASH-500":
        t0 = cy0 + ch
        pts = [(0, t0), (0, t0 + 30), (6, t0 + 40), (20, t0 + 42), (70, t0 + 34)]
        if rot_deg == 90: pts = [(0, y) for _, y in pts]
        if rot_deg == 180: pts = [(-x, y) for x, y in pts]
        d.line([(X(x), Y(y)) for x, y in pts], fill=(200, 202, 198), width=int(6 * S), joint="curve")
    # dimension line
    d.line([X(-R), Y(-6), X(R), Y(-6)], fill=(60, 60, 60), width=2)
    d.text((X(-R), Y(-7)), f'Ø{dm["body_diameter"]} mm', font=SMALL, fill=(60, 60, 60))
    return img


def main():
    for c in CHEMICALS:
        label = Image.open(os.path.join(ROOT, "build", "labels", f'LBL-{c["chemical_id"]}.png'))
        views = [view(c, a, label) for a in (0, 90, 180)]
        w, h = sum(v.width for v in views) + 40, views[0].height + 70
        sheet = Image.new("RGB", (w, h), (255, 255, 255))
        d = ImageDraw.Draw(sheet)
        d.text((20, 12), f'{c["chemical_id"]}  {c["label_name"]}  ·  {c["container"]["family"]}  ·  height {c["container"]["dims_mm"]["height_with_cap"]} mm', font=FONT, fill=(20, 20, 20))
        x = 10
        for v, name in zip(views, ("FRONT", "SIDE (90°)", "REAR")):
            sheet.paste(v, (x, 60))
            d.text((x + 10, 64), name, font=SMALL, fill=(80, 80, 80))
            x += v.width + 10
        sheet.save(os.path.join(ROOT, "previews", f'{c["chemical_id"]}_front_side_rear.png'), optimize=True)
        print(c["chemical_id"], sheet.size)


if __name__ == "__main__":
    main()
