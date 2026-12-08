"""CI check: the committed inventory JSON must match what the batch data files produce.

Rebuilds the inventory from chemicals/tools/batch*_data.py and compares it with the
committed copies in chemicals/data/, src/data/ and app/assets/chemicals/. The
"generated" date is ignored, since it changes on every build. Exits 1 with a short
report if anything differs, so a hand-edited JSON file or a forgotten
`build_batch.py && sync_to_apps.py` run fails the pipeline.

Run from the repository root:  python3 chemicals/tools/check_in_sync.py
"""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "chemicals/data/edulabs_chemicals.json"
COPIES = [
    ROOT / "src/data/chemicals_inventory.json",
    ROOT / "app/assets/chemicals/chemicals_inventory.json",
]


def load(path: Path) -> dict:
    d = json.loads(path.read_text(encoding="utf-8"))
    d.pop("generated", None)
    return d


def diff_records(old: dict, new: dict) -> list[str]:
    """Name the records and top-level keys that differ, for a readable CI log."""
    out = []
    for key in sorted(set(old) | set(new)):
        if key == "chemicals":
            continue
        if old.get(key) != new.get(key):
            out.append(f"top-level key '{key}' differs")
    a = {c["chemical_id"]: c for c in old.get("chemicals", [])}
    b = {c["chemical_id"]: c for c in new.get("chemicals", [])}
    for cid in sorted(set(a) | set(b)):
        if cid not in a:
            out.append(f"{cid}: missing from the committed file")
        elif cid not in b:
            out.append(f"{cid}: no longer produced by the batch data files")
        elif a[cid] != b[cid]:
            fields = sorted(k for k in set(a[cid]) | set(b[cid]) if a[cid].get(k) != b[cid].get(k))
            out.append(f"{cid}: fields differ: {', '.join(fields)}")
    return out


def main() -> int:
    committed = {p: load(p) for p in [DATA, *COPIES]}
    problems: list[str] = []

    for copy in COPIES:
        if committed[copy] != committed[DATA]:
            problems.append(f"{copy.relative_to(ROOT)} does not match {DATA.relative_to(ROOT)}:")
            problems += [f"  {line}" for line in diff_records(committed[DATA], committed[copy])]

    subprocess.run([sys.executable, str(ROOT / "chemicals/tools/build_batch.py")], check=True, cwd=ROOT,
                   stdout=subprocess.DEVNULL)
    rebuilt = load(DATA)
    if rebuilt != committed[DATA]:
        problems.append(f"{DATA.relative_to(ROOT)} is out of date with the batch data files:")
        problems += [f"  {line}" for line in diff_records(committed[DATA], rebuilt)]

    if problems:
        print("Inventory out of sync. Fix by running:\n"
              "  python3 chemicals/tools/build_batch.py && python3 chemicals/tools/sync_to_apps.py\n")
        print("\n".join(problems))
        return 1
    print(f"Inventory in sync: {len(rebuilt['chemicals'])} records, web and app copies match.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
