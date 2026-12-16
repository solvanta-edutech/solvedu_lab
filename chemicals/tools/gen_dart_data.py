"""Regenerate the data blocks of app/lib/engine/lab_data.dart from the web bench JSON.

The web bench (src/data/items.json, src/data/reactions.json) is the source of truth.
This rewrites the blocks between `// BEGIN GENERATED <name>` and `// END GENERATED <name>`
in lab_data.dart: stockroom items, species colours, precipitates, reactions, spectators
and no-reaction pairs. Hand-written Batch 1 shelf items are left alone.

Run from the repository root:  python3 chemicals/tools/gen_dart_data.py
The Dart tests (app/test/batch1_test.dart) check the result against the JSON.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DART = ROOT / "app/lib/engine/lab_data.dart"
ITEMS = json.loads((ROOT / "src/data/items.json").read_text(encoding="utf-8"))
DATA = json.loads((ROOT / "src/data/reactions.json").read_text(encoding="utf-8"))
INV = {c["chemical_id"]: c for c in json.loads((ROOT / "src/data/chemicals_inventory.json").read_text(encoding="utf-8"))["chemicals"]}


def s(x: str) -> str:
    return "'" + x.replace("\\", "\\\\").replace("'", "\\'").replace("$", "\\$") + "'"


def num(x) -> str:
    return repr(float(x))


def smap(m: dict) -> str:
    return "{" + ", ".join(f"{s(k)}: {num(v)}" for k, v in m.items()) + "}"


def colour(hex_: str) -> str:
    return "0xFF" + hex_.lstrip("#").upper()


def hazard_line(c: dict):
    h = c["label"]["hazard_statements"]
    if not h:
        return None
    text = " ".join(x["text"] for x in h)
    sig = c["label"]["signal_word"]
    return text if sig in ("None", "") else f"{sig}: {text}"


def stock_items() -> str:
    out = []
    for i in ITEMS:
        if i.get("shelf") != "stock":
            continue
        kind = {"liquid": "ItemKind.liquid", "solid": "ItemKind.solid", "indicator": "ItemKind.indicator"}[i["kind"]]
        lines = ["  LabItem(", f"    id: {s(i['id'])},", f"    chemId: {s(i['chemId'])},", f"    name: {s(i['name'])},",
                 f"    formula: {s(i['formula'])},", f"    label: {s(i['label'])},", f"    kind: {kind},",
                 *([f"    form: {s(i['form'])},"] if i.get("form") else []),  # particle form (sodium pieces, MnO2 powder)
                 f"    volumeMl: {num(i['dispense']['volumeMl'])},", f"    adds: {smap(i['dispense']['adds'])},",
                 f"    color: {colour(i['color'])},"]
        h = hazard_line(INV[i["chemId"]])
        if h:
            lines.append(f"    hazard: {s(h)},")
        lines.append("    stock: true,")
        if i.get("modelled") is False:
            lines.append("    modelled: false,")
        if i.get("caution"):
            lines.append(f"    caution: {s(i['caution'])},")
        lines.append("  ),")
        out.append("\n".join(lines))
    return "\n".join(out)


def colours() -> str:
    out = []
    for c in DATA.get("colours", []):
        extra = []
        if c.get("dilute"):
            extra.append(f"diluteBelowM: {num(c['dilute']['belowM'])}, diluteLabel: {s(c['dilute']['label'])}")
        if c.get("with"):
            extra.append(f"withSpecies: {s(c['with'])}")
        tail = (", " + ", ".join(extra)) if extra else ""
        out.append(f"  SpeciesColour({s(c['species'])}, {colour(c['color'])}, {s(c['label'])}, {num(c['minM'])}, {num(c['fullM'])}{tail}),")
    return "\n".join(out)


def precipitates() -> str:
    return "\n".join(f"  PrecipitateColour({s(p['species'])}, {colour(p['color'])}, {s(p['label'])})," for p in DATA.get("precipitates", []))


def reactions() -> str:
    out = []
    for r in DATA["reactions"]:
        lines = ["  LabReaction(", f"    id: {s(r['id'])},", f"    name: {s(r['name'])},", f"    equation: {s(r['equation'])},",
                 f"    reactants: {smap(r['reactants'])},", f"    products: {smap(r['products'])},",
                 f"    mode: ReactionMode.{r['mode']},", f"    deltaHkJ: {num(r['deltaH_kJ'])},",
                 "    observations: [" + ", ".join(s(o) for o in r["observations"]) + "],"]
        if "rateK" in r:
            lines.append(f"    rateK: {num(r['rateK'])},")
        if "Ea_kJ" in r:
            lines.append(f"    eaKJ: {num(r['Ea_kJ'])},")
        if "autocat" in r:
            lines.append(f"    autocatSpecies: {s(r['autocat']['species'])},")
            lines.append(f"    autocatHalfConc: {num(r['autocat']['halfConc'])},")
        lines.append(f"    verifiedBy: {s(r['verifiedBy'])},")
        lines.append("  ),")
        out.append("\n".join(lines))
    return "\n".join(out)


def spectators() -> str:
    return "  " + ", ".join(s(x) for x in DATA["spectators"]) + ","


def no_reaction() -> str:
    return "\n".join(f"  ({s(a)}, {s(b)})," for a, b in DATA["noReaction"])


BLOCKS = {
    "stock-items": stock_items,
    "colours": colours,
    "precipitates": precipitates,
    "reactions": reactions,
    "spectators": spectators,
    "no-reaction": no_reaction,
}


INSTR_DART = ROOT / "app/lib/engine/instruments.dart"
TRIPLE = "'" * 3


def instruments_json() -> str:
    """The instrument specs as a raw Dart string, parsed at start-up (same data as the web)."""
    spec = json.loads((ROOT / "src/data/instruments.json").read_text(encoding="utf-8"))
    text = json.dumps(spec, ensure_ascii=False, indent=1)
    assert TRIPLE not in text
    return f"const String instrumentsJson = r{TRIPLE}\n{text}\n{TRIPLE};"


SEP_DART = ROOT / "app/lib/engine/separation.dart"


def separation_json() -> str:
    """Separation data (densities, boiling points, volumes) as a raw Dart string."""
    spec = json.loads((ROOT / "src/data/separation.json").read_text(encoding="utf-8"))
    text = json.dumps(spec, ensure_ascii=False, indent=1)
    assert TRIPLE not in text
    return f"const String separationJson = r{TRIPLE}\n{text}\n{TRIPLE};"


def main() -> int:
    for path, blocks in ((DART, BLOCKS), (INSTR_DART, {"instruments-json": instruments_json}), (SEP_DART, {"separation-json": separation_json})):
        if regenerate(path, blocks):
            return 1
    return 0


def regenerate(path: Path, blocks: dict) -> int:
    src = path.read_text(encoding="utf-8")
    for name, fn in blocks.items():
        pat = re.compile(rf"(// BEGIN GENERATED {re.escape(name)}[^\n]*\n)(.*?)(^[ \t]*// END GENERATED {re.escape(name)})", re.S | re.M)
        if not pat.search(src):
            print(f"missing markers for {name}", file=sys.stderr)
            return 1
        src = pat.sub(lambda m: m.group(1) + fn() + "\n" + m.group(3), src)
    path.write_text(src, encoding="utf-8")
    print(f"regenerated {len(blocks)} blocks in {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
