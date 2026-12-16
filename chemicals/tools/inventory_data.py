"""All EduLabs inventory batches in one place for the build tools.

Each batch file holds its own records plus the CLP wordings and source links it adds;
this module merges them. Add a new batch by importing it here and appending to BATCHES.
"""
from batch1_data import CHEMICALS as _BATCH_1, H, P, SRC, SUPPLIER, PREPARED  # noqa: F401
import batch2_data as _b2
import batch7_9_data as _b79
import batch10_data as _b10

BATCHES = {
    "1": "Acid-base titration set",
    "1b": "Bench reagents",
    "2": "Redox titration set",
    "7": "Solvents and drying agents",
    "8": "Advanced standards",
    "9": "Advanced organic tests",
    "10": "Reactive metals and gas preparation",
}

for extra, target in ((_b2.H_ADD, H), (_b2.P_ADD, P), (_b2.SRC_ADD, SRC),
                      (_b79.H_ADD, H), (_b79.P_ADD, P), (_b79.SRC_ADD, SRC),
                      (_b10.H_ADD, H), (_b10.P_ADD, P), (_b10.SRC_ADD, SRC)):
    clash = {k for k in extra if k in target and target[k] != extra[k]}
    assert not clash, f"conflicting definitions for {sorted(clash)}"
    target.update(extra)

CHEMICALS = _BATCH_1 + _b2.BATCH_2 + _b79.BATCH_7_9 + _b10.BATCH_10

_ids = [c["chemical_id"] for c in CHEMICALS]
assert len(_ids) == len(set(_ids)), "duplicate chemical_id"
for c in CHEMICALS:
    g = c["ghs"]
    missing = [h for h in g["hazard_statements"] if h not in H] + [p for p in g["precautionary_statements"] if p not in P]
    missing += [k for k in c["sources"] if k not in SRC]
    assert not missing, f'{c["chemical_id"]}: undefined {missing}'
    assert c["batch"] in BATCHES, f'{c["chemical_id"]}: unknown batch {c["batch"]}'
