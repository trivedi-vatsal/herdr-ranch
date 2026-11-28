#!/usr/bin/env python3
"""Reads Claude Code transcripts for ranch-history. Spec: docs/history.md.

  history.py list        -> JSON array of sessions, newest first
  history.py show FILE   -> {"total": n, "messages": [...]} (the last SHOW_MAX)

Transcripts live in ~/.claude/projects/<project>/<session id>.jsonl. Together
they run to gigabytes, so `list` caches each file's entry by (mtime, size) and
only re-reads files that changed. Out of process so the window never parses them.
"""
import glob
import json
import os
import sys
from datetime import datetime

HOME = os.path.expanduser("~")
CACHE = os.path.join(HOME, ".cache", "ranch-history", "index.json")
TITLE_MAX = 160
TEXT_MAX = 6000
SHOW_MAX = 400


def clip(text, n):
    return text if len(text) <= n else text[: n - 1] + "…"


def ms(ts):
    try:
        return int(datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def noise(text):
    """Injected context (command tags, reminders, caveats), not something typed."""
    t = text.lstrip()
    return not t or t.startswith(("<", "Caveat:", "[Request interrupted"))


def records(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:  # a line still being written
                continue


def parts(d):
    """(kind, payload) for each piece of a user/assistant message."""
    content = (d.get("message") or {}).get("content")
    if isinstance(content, str):
        yield "text", content
        return
    for p in content or []:
        if isinstance(p, dict) and p.get("type") == "text" and p.get("text"):
            yield "text", p["text"]
        elif isinstance(p, dict) and p.get("type") == "tool_use":
            yield "tool", tool_line(p.get("name", "tool"), p.get("input"))


def tool_line(name, args):
    if isinstance(args, dict):
        for k in ("command", "file_path", "path", "pattern", "query", "url", "description", "prompt"):
            if isinstance(args.get(k), str) and args[k]:
                return f"{name} · {clip(' '.join(args[k].split()), 200)}"
    return name


def conversation(path):
    """Yields (record, role, text) for what the panel shows; role is user, assistant or tool."""
    for d in records(path):
        t = d.get("type")
        if t not in ("user", "assistant") or d.get("isSidechain") or d.get("isMeta"):
            continue
        for kind, text in parts(d):
            if kind == "tool":
                yield d, "tool", text
            elif not (t == "user" and noise(text)):
                yield d, t, text


def index(path):
    title = ai_title = first = cwd = None
    created = updated = turns = 0
    for d in records(path):
        t = d.get("type")
        if t == "custom-title":
            title = d.get("customTitle") or title
        elif t == "ai-title":
            ai_title = d.get("aiTitle") or ai_title
        elif t in ("user", "assistant") and not d.get("isSidechain"):
            cwd = cwd or d.get("cwd")
            ts = ms(d.get("timestamp"))
            if ts:
                created = created or ts
                updated = max(updated, ts)
            typed = t == "user" and not d.get("isMeta") and next(
                (x for k, x in parts(d) if k == "text" and not noise(x)), None)
            if typed:
                turns += 1
                first = first or typed
    if not turns:
        return None
    return {"id": os.path.splitext(os.path.basename(path))[0], "file": path, "cwd": cwd,
            "created": created, "updated": updated, "turns": turns,
            "title": clip(" ".join((title or ai_title or first).split()), TITLE_MAX)}


def cmd_list():
    try:
        with open(CACHE) as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    fresh, sessions = {}, []
    for path in glob.glob(os.path.join(HOME, ".claude", "projects", "*", "*.jsonl")):
        try:
            st = os.stat(path)
        except OSError:
            continue
        stamp = [int(st.st_mtime * 1000), st.st_size]
        hit = cache.get(path)
        if hit and hit["stamp"] == stamp:
            entry = hit["session"]
        else:
            try:
                entry = index(path)
            except Exception:  # one unreadable transcript never hides the rest
                entry = None
        fresh[path] = {"stamp": stamp, "session": entry}
        if entry:
            sessions.append(entry)
    try:
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with open(CACHE + ".tmp", "w") as f:
            json.dump(fresh, f)
        os.replace(CACHE + ".tmp", CACHE)
    except OSError:
        pass
    return sorted(sessions, key=lambda s: s["updated"], reverse=True)


def cmd_show(path):
    out = []
    for d, role, text in conversation(path):
        text = clip(text.strip(), TEXT_MAX)
        if not text:
            continue
        if role == "tool" and out and out[-1]["role"] == "tool":
            out[-1]["text"] += "\n" + text  # a burst of tool calls reads as one block
        else:
            out.append({"role": role, "text": text, "time": ms(d.get("timestamp"))})
    return {"total": len(out), "messages": out[-SHOW_MAX:]}


if __name__ == "__main__":
    args = sys.argv[1:]
    if args == ["list"]:
        result = cmd_list()
    elif len(args) == 2 and args[0] == "show":
        result = cmd_show(args[1])
    else:
        sys.exit(__doc__)
    json.dump(result, sys.stdout, ensure_ascii=False, separators=(",", ":"))
