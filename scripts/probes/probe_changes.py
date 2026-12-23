# Run from the repo root: python scripts/probes/probe_changes.py <log file>
"""Log every telemetry field that changes (except fast-moving noise), plus unknown fields, with timestamps."""
import sys, time, json, re
sys.path.insert(0, "."); sys.path.insert(0, "src"); sys.path.insert(0, "proto")
from google.protobuf.json_format import MessageToDict
from src import config_store
from src.client import telemetry_frames

OUT = sys.argv[1]
NOISY = re.compile(r"^header|instruments\.(?!speed$)|position|velocity|orientation|angular|game_time|heart_rate|temperature|"
                   r"performance|debug|\.current$|gravity$|pressure$|radiation|frame_|fps|ping|bps|_ms$|hitch|vram|"
                   r"force_feedback\.(?!.*event)|spool_ratio|calibration_ratio")
def rounded(k, v):
    if not isinstance(v, float): return v
    if k.endswith("instruments.speed"): return round(v)
    if "remaining_distance" in k: return round(v / 1e8) / 10  # Gm, 0.1 steps
    if "eta_seconds" in k: return round(v / 10) * 10
    return v

def flat(d, prefix=""):
    out = {}
    if isinstance(d, dict):
        for k, v in d.items():
            out.update(flat(v, f"{prefix}{k}."))
    elif isinstance(d, list):
        for i, v in enumerate(d):
            out.update(flat(v, f"{prefix}{i}."))
    else:
        out[prefix[:-1]] = d
    return out

def unknown(msg, path=""):
    found = []
    try:
        uf = msg.UnknownFields()
        if len(uf): found.append(f"{path or 'frame'}: {len(uf)} unknown field(s) " + ",".join(str(f.field_number) for f in uf))
    except Exception:
        pass
    for fd, val in msg.ListFields():
        if fd.message_type is None: continue
        rep = getattr(fd, "is_repeated", None); rep = rep if rep is not None else fd.label == fd.LABEL_REPEATED
        items = val if rep else [val]
        for i, item in enumerate(items):
            found += unknown(item, f"{path}.{fd.name}" + (f"[{i}]" if rep else ""))
    return found

prev = {}; seen_unknown = set()
with open(OUT, "a", encoding="utf-8") as log:
    def emit(line):
        line = time.strftime("%H:%M:%S ") + line
        print(line, flush=True); log.write(line + "\n"); log.flush()
    emit("probe started")
    for frame in telemetry_frames(config_store.load_config().get("passphrase")):
        cur = {k: rounded(k, v) for k, v in flat(MessageToDict(frame, preserving_proto_field_name=True)).items()}
        for k in sorted(set(cur) | set(prev)):
            if NOISY.search(k): continue
            if cur.get(k) != prev.get(k):
                if prev: emit(f"{k}: {prev.get(k)!r} -> {cur.get(k)!r}")
        for u in unknown(frame):
            if u not in seen_unknown:
                seen_unknown.add(u); emit("UNKNOWN " + u)
        prev = cur
