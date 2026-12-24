"""Copy the built inventory into the web bench and the Flutter app.

Run after build_batch.py:
    python3 chemicals/tools/sync_to_apps.py      (from the repo root)

- data/edulabs_chemicals.json -> src/data/chemicals_inventory.json and app/assets/chemicals/
- build/labels/*.png          -> public/chemicals/labels/ and app/assets/chemicals/labels/
- pictograms/*.png            -> public/chemicals/pictograms/ and app/assets/chemicals/pictograms/
- build/models/*.glb          -> public/chemicals/models/*.gltf.json (glTF as JSON: the artifact host
                                 does not serve .glb) and LBL-*.webp beside it (the small label)

The web models are made light to open on a phone. The picture is not in the model: the lab hangs
the small label (1024 px wide) on the bottle, and the full 4096 px PNG only while it is read close
up (src/scene/label-images.ts). The numbers are rounded to a few micrometres, so they
compress well, and smooth normals are added, so a round bottle is not drawn with facets.
"""
import base64, glob, json, math, os, shutil, struct

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CHEM = os.path.dirname(HERE)
REPO = os.path.dirname(CHEM)


def copy(src_glob, dest):
    os.makedirs(dest, exist_ok=True)
    for f in sorted(glob.glob(src_glob)):
        shutil.copy2(f, dest)


SMALL_LABEL_W = 1024
WEBP_QUALITY = 85


def small_label(png, dest):
    """The label every bottle wears until it is read close up."""
    im = Image.open(png).convert("RGB")
    im = im.resize((SMALL_LABEL_W, round(SMALL_LABEL_W * im.height / im.width)), Image.LANCZOS)
    im.save(dest, "WEBP", quality=WEBP_QUALITY, method=6)


def read_glb(src):
    b = open(src, "rb").read()
    magic, _, length = struct.unpack_from("<III", b, 0)
    assert magic == 0x46546C67, f"not a GLB: {src}"
    off, js, binc = 12, None, b""
    while off < length:
        clen, ctype = struct.unpack_from("<II", b, off)
        off += 8
        chunk = b[off:off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            binc = chunk
    return js, binc


def read_accessor(js, binc, i):
    a = js["accessors"][i]
    v = js["bufferViews"][a["bufferView"]]
    dtype = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
    assert "byteStride" not in v
    out = np.frombuffer(binc, dtype, a["count"] * n, v.get("byteOffset", 0) + a.get("byteOffset", 0))
    return out if n == 1 else out.reshape(-1, n)


def corner_normals(pos, faces, crease_deg):
    """A normal for each corner of each face: smooth across gentle bends, sharp across a crease.

    Faces count by area, so a narrow bevel takes the bend and the flat parts beside it stay flat."""
    _, weld = np.unique(np.round(pos * 1e6).astype(np.int64), axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    p = pos[faces].astype(float)
    area = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    size = np.linalg.norm(area, axis=1, keepdims=True)
    unit = area / np.maximum(size, 1e-20)
    at = [[] for _ in range(weld.max() + 1)]
    for f, face in enumerate(faces):
        for v in face:
            at[weld[v]].append(f)
    limit = math.cos(math.radians(crease_deg))
    out = np.zeros((len(faces), 3, 3))
    for f, face in enumerate(faces):
        for k, v in enumerate(face):
            near = np.array(at[weld[v]])
            n = area[near[unit[near] @ unit[f] >= limit]].sum(axis=0)
            length = np.linalg.norm(n)
            out[f, k] = n / length if length > 1e-20 else unit[f]
    return out


def crease_for(name):
    return 20 if name.startswith("chip") else 60  # marble chips keep their broken faces


def web_model(src, label_file, dest):
    """One bottle as glTF JSON: same parts, names, sizes and triangles as the GLB, without the picture."""
    js, binc = read_glb(src)
    out, views, accessors = bytearray(), [], []

    def put(data, kind, target, bounds=False):
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": data.nbytes, "target": target})
        a = {"bufferView": len(views) - 1, "componentType": {"uint16": 5123, "float32": 5126}[data.dtype.name],
             "count": len(data), "type": kind}
        if bounds:
            a["min"], a["max"] = [[float(x) for x in f(axis=0)] for f in (data.min, data.max)]
        accessors.append(a)
        out.extend(data.tobytes())
        out.extend(b"\0" * (-len(out) % 4))
        return len(accessors) - 1

    for m in js["meshes"]:
        for prim in m["primitives"]:
            at = prim["attributes"]
            pos = read_accessor(js, binc, at["POSITION"])
            faces = read_accessor(js, binc, prim["indices"]).reshape(-1, 3)
            normal = corner_normals(pos, faces, crease_for(m["name"]))
            # Rounded in powers of two, which leaves whole bytes empty for gzip: 8 micrometres, 0.03 degrees.
            cols = [np.round(pos[faces].reshape(-1, 3) * 2.0 ** 17) / 2 ** 17, np.round(normal.reshape(-1, 3) * 2048) / 2048]
            if m["name"] in ("body", "contents", "label"):  # nothing else is drawn with a picture
                cols.append(np.round(read_accessor(js, binc, at["TEXCOORD_0"])[faces].reshape(-1, 2) * 4096) / 4096)
            rows = np.hstack(cols).astype(np.float32) + 0.0  # (no minus zero)
            verts, first, index = np.unique(rows, axis=0, return_index=True, return_inverse=True)
            order = np.argsort(first)  # in the order they are met, which also compresses better
            rank = np.empty_like(order)
            rank[order] = np.arange(len(order))
            verts = np.ascontiguousarray(verts[order])
            assert len(verts) < 65536
            prim["indices"] = put(rank[index.reshape(-1)].astype(np.uint16), "SCALAR", 34963)
            prim["attributes"] = {"POSITION": put(np.ascontiguousarray(verts[:, :3]), "VEC3", 34962, bounds=True),
                                  "NORMAL": put(np.ascontiguousarray(verts[:, 3:6]), "VEC3", 34962)}
            if verts.shape[1] > 6:
                prim["attributes"]["TEXCOORD_0"] = put(np.ascontiguousarray(verts[:, 6:]), "VEC2", 34962)

    js["accessors"], js["bufferViews"] = accessors, views
    js["buffers"] = [{"byteLength": len(out), "uri": "data:application/octet-stream;base64," + base64.b64encode(out).decode()}]
    # WebP where the reader knows it, else the PNG.
    js["images"] = [{"uri": f"../labels/{label_file}.png"}, {"uri": f"{label_file}.webp", "mimeType": "image/webp"}]
    js["textures"] = [{"source": 0, "extensions": {"EXT_texture_webp": {"source": 1}}}]
    js["extensionsUsed"] = ["EXT_texture_webp"]
    with open(dest, "w") as fh:
        json.dump(js, fh, separators=(",", ":"))


def main():
    inv = os.path.join(CHEM, "data", "edulabs_chemicals.json")
    shutil.copy2(inv, os.path.join(REPO, "src", "data", "chemicals_inventory.json"))
    os.makedirs(os.path.join(REPO, "app", "assets", "chemicals"), exist_ok=True)
    shutil.copy2(inv, os.path.join(REPO, "app", "assets", "chemicals", "chemicals_inventory.json"))
    for dest in ("public/chemicals", "app/assets/chemicals"):
        copy(os.path.join(CHEM, "build", "labels", "*.png"), os.path.join(REPO, dest, "labels"))
        copy(os.path.join(CHEM, "pictograms", "*.png"), os.path.join(REPO, dest, "pictograms"))
    out = os.path.join(REPO, "public", "chemicals", "models")
    os.makedirs(out, exist_ok=True)
    records = json.load(open(inv, encoding="utf-8"))["chemicals"]
    for c in records:
        name = os.path.basename(c["asset_3d"]["file"])[:-4]
        label = os.path.basename(c["label"]["texture"])[:-4]
        small_label(os.path.join(CHEM, "build", "labels", label + ".png"), os.path.join(out, label + ".webp"))
        web_model(os.path.join(CHEM, "build", "models", name + ".glb"), label, os.path.join(out, name + ".gltf.json"))
    print("synced", len(records), "records")


if __name__ == "__main__":
    main()
