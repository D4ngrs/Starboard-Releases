# Run from the repo root: python scripts/probes/probe_combat.py <log file>
"""Combat probe: millisecond timestamps for warning lights, hits (ship health, shield faces, player health),
events, CrimeStat, gunfire/stick shaker rumble, countermeasures and weapon readiness. Rounds noisy floats."""
import sys, time
sys.path.insert(0, "."); sys.path.insert(0, "src"); sys.path.insert(0, "proto")
from google.protobuf.json_format import MessageToDict
from src import config_store
from src.client import telemetry_frames

OUT = sys.argv[1]
def flat(d, prefix=""):
    out = {}
    if isinstance(d, dict):
        for k, v in d.items(): out.update(flat(v, f"{prefix}{k}."))
    elif isinstance(d, list):
        for i, v in enumerate(d): out.update(flat(v, f"{prefix}{i}."))
    else: out[prefix[:-1]] = d
    return out

KEEP = ("vehicle.state.annunciators", "vehicle.state.health", "vehicle.state.shields", "actor.vitals.health.current",
        "events.", "actor.state.crime_stat", "actor.state.location.armistice", "actor.state.operator_mode",
        "weapons.countermeasures", "weapons.weapons", "force_feedback.gunfire", "force_feedback.stick_shaker",
        "actor.state.locomotion", "vehicle.state.name", "actor.vitals.heart_rate")
def value(k, v):
    if isinstance(v, float):
        if "heart_rate" in k: return round(v / 10) * 10      # only bigger heart-rate moves
        if "force_feedback" in k: return round(v, 1)
        return round(v, 2)
    return v

prev = None
with open(OUT, "a", encoding="utf-8") as log:
    def emit(line):
        t = time.time(); line = time.strftime("%H:%M:%S", time.localtime(t)) + f".{int(t * 1000) % 1000:03d} " + line
        print(line, flush=True); log.write(line + "\n"); log.flush()
    emit("combat probe started")
    for frame in telemetry_frames(config_store.load_config().get("passphrase")):
        cur = {k: value(k, v) for k, v in flat(MessageToDict(frame, preserving_proto_field_name=True)).items() if k.startswith(KEEP)}
        if prev is not None:
            for k in sorted(set(cur) | set(prev)):
                if cur.get(k) != prev.get(k): emit(f"{k}: {prev.get(k)!r} -> {cur.get(k)!r}")
        prev = cur
