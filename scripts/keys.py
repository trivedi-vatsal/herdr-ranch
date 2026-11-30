#!/usr/bin/env python3
"""Merge this repo's key sections, preserving all other sections and bindings."""
import json
import os
from pathlib import Path
import sys
import tempfile

def merge(target):
    source = Path(__file__).resolve().parent.parent / "keys.json"
    current = json.loads(target.read_text()) if target.exists() else {}
    for section, bindings in json.loads(source.read_text()).items():
        current.setdefault(section, {}).update(bindings)
    result = json.dumps(current, indent=2, ensure_ascii=False) + "\n"
    if target.exists() and target.read_text() == result:
        return
    fd, temporary = tempfile.mkstemp(prefix=".ranch-keys-", dir=target.parent)
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(result)
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)

if __name__ == "__main__":
    merge(Path(sys.argv[1]))
