"""Copy the built inventory into the web bench and the Flutter app.

Run after build_batch.py:
    python3 chemicals/tools/sync_to_apps.py      (from the repo root)

- data/edulabs_chemicals.json -> src/data/chemicals_inventory.json and app/assets/chemicals/
- build/labels/*.png          -> public/chemicals/labels/ and app/assets/chemicals/labels/
- pictograms/*.png            -> public/chemicals/pictograms/ and app/assets/chemicals/pictograms/
- build/models/*.glb          -> public/chemicals/models/*.gltf.json (self-contained glTF; the
                                 artifact host does not serve .glb)
"""
import base64, glob, json, os, shutil, struct

HERE = os.path.dirname(os.path.abspath(__file__))
CHEM = os.path.dirname(HERE)
REPO = os.path.dirname(CHEM)


def copy(src_glob, dest):
    os.makedirs(dest, exist_ok=True)
    for f in sorted(glob.glob(src_glob)):
        shutil.copy2(f, dest)


def glb_to_gltf_json(src, dest):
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
    js["buffers"][0]["uri"] = "data:application/octet-stream;base64," + base64.b64encode(binc).decode()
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
    for f in sorted(glob.glob(os.path.join(CHEM, "build", "models", "*.glb"))):
        glb_to_gltf_json(f, os.path.join(out, os.path.basename(f)[:-4] + ".gltf.json"))
    print("synced", len(json.load(open(inv))["chemicals"]), "records")


if __name__ == "__main__":
    main()
