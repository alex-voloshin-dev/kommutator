#!/usr/bin/env python3
"""Build a deterministic diagnostic MCPB without installing anything."""
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parent
if len(sys.argv) != 2:
    raise SystemExit("Usage: python3 pack.py /absolute/output.mcpb")
target = Path(sys.argv[1])
if not target.is_absolute() or target.suffix != ".mcpb":
    raise SystemExit("Choose an absolute .mcpb output path")
manifest = json.loads((root / "manifest.json").read_text())
if manifest["manifest_version"] != "0.3" or manifest["server"]["entry_point"] != "server.mjs":
    raise SystemExit("Unexpected probe manifest")
output = io.BytesIO()
with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_STORED) as archive:
    for name in ["LICENSE", "README.md", "manifest.json", "server.mjs"]:
        entry = zipfile.ZipInfo(name, (2026, 12, 3, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (root / name).read_bytes())
payload = output.getvalue()
with target.open("xb") as handle:
    handle.write(payload)
print(json.dumps({"bytes": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}))
