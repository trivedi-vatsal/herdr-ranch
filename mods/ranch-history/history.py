#!/usr/bin/env python3
"""Reads Claude Code and Codex transcripts for ranch-history. Spec: docs/history.md.

  history.py list              -> JSON array of sessions, newest first
  history.py show AGENT FILE   -> {"total": n, "messages": [...]} (the last SHOW_MAX)

Claude: ~/.claude/projects/<project>/<session id>.jsonl
Codex:  ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, renames in ~/.codex/session_index.jsonl
Together they run to gigabytes, so `list` caches each file's entry by (mtime, size)
and only re-reads files that changed. Out of process so the window never parses them.
"""
import glob
import json
import os
import re
import sys
from datetime import datetime

HOME = os.path.expanduser("~")
CACHE = os.path.join(HOME, ".cache", "ranch-history", "index.json")
CACHE_VERSION = 2
TITLE_MAX = 160
TEXT_MAX = 6000
SHOW_MAX = 400


def clip(text, n):
    return text if len(text) <= n else text[: n - 1] + "…"


def oneline(text, n):
    return clip(" ".join(text.split()), n)


def ms(ts):
    try:
        return int(datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def noise(text):
    """Injected context (command tags, reminders, AGENTS.md, caveats), not something typed."""
    t = text.lstrip()
    return not t or t.startswith(("<", "# AGENTS.md", "Caveat:", "[Request interrupted"))


def records(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:  # a line still being written
                continue


def text_of(role, content):
    """A message's visible text; for the user, only what was typed (empty if nothing)."""
    if isinstance(content, str):
        content = [{"type": "text", "text": content}]
    texts = [p["text"] for p in content or [] if isinstance(p, dict) and p.get("text")
             and p.get("type") in ("text", "input_text", "output_text")]
    return "\n\n".join(t for t in texts if not (role == "user" and noise(t)))


def tool_line(name, args):
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except ValueError:  # Codex `exec` input is JS: show the shell command it runs
            m = re.search(r'cmd:\s*"((?:[^"\\]|\\.)*)"', args)
            return f"{name} · {oneline(m.group(1) if m else args, 200)}"
    if isinstance(args, dict):
        for k in ("command", "cmd", "file_path", "path", "pattern", "query", "url", "description", "prompt"):
            v = args.get(k)
            if isinstance(v, list):
                v = " ".join(map(str, v))
            if isinstance(v, str) and v:
                return f"{name} · {oneline(v, 200)}"
    return name


# Each reader yields (role, payload, ms): role user / assistant / tool with the
# text as payload, or "meta" with a dict of session fields.

def claude(path):
    for d in records(path):
        t = d.get("type")
        if t == "custom-title":
            yield "meta", {"title": d.get("customTitle")}, 0
        elif t == "ai-title":
            yield "meta", {"ai_title": d.get("aiTitle")}, 0
        elif t in ("user", "assistant") and not d.get("isSidechain"):
            ts = ms(d.get("timestamp"))
            yield "meta", {"cwd": d.get("cwd")}, ts
            if d.get("isMeta"):
                continue
            content = (d.get("message") or {}).get("content")
            text = text_of(t, content)
            if text:
                yield t, text, ts
            for p in content if isinstance(content, list) else []:
                if isinstance(p, dict) and p.get("type") == "tool_use":
                    yield "tool", tool_line(p.get("name", "tool"), p.get("input")), ts


def codex(path):
    for d in records(path):
        p, ts = d.get("payload") or {}, ms(d.get("timestamp"))
        if d.get("type") == "session_meta":
            source = p.get("source")
            yield "meta", {"id": p.get("id"), "cwd": p.get("cwd"), "created": ms(p.get("timestamp")) or ts,
                           "subagent": isinstance(source, dict) and "subagent" in source}, ts
        elif d.get("type") != "response_item":
            continue
        elif p.get("type") == "message" and p.get("role") in ("user", "assistant"):
            text = text_of(p["role"], p.get("content"))
            if text:
                yield p["role"], text, ts
        elif p.get("type") in ("function_call", "custom_tool_call", "local_shell_call"):
            yield "tool", tool_line(p.get("name") or "shell", p.get("arguments") or p.get("input") or p.get("action")), ts


READERS = {"claude": claude, "codex": codex}


def index(agent, path):
    info = {}
    created = updated = turns = 0
    first = None
    for role, payload, ts in READERS[agent](path):
        if role == "meta":
            if payload.get("subagent"):
                return None  # a sub-agent's thread, not a conversation
            for k, v in payload.items():  # titles: the last one wins; the rest: the first
                if v and (k in ("title", "ai_title") or k not in info):
                    info[k] = v
        if ts:
            created = created or ts
            updated = max(updated, ts)
        if role == "user":
            turns += 1
            first = first or payload
    if not turns:
        return None
    sid = info.get("id") or os.path.splitext(os.path.basename(path))[0]  # Claude: the file name
    return {"agent": agent, "id": sid, "file": path, "cwd": info.get("cwd"),
            "created": info.get("created") or created, "updated": updated, "turns": turns,
            "title": oneline(info.get("title") or info.get("ai_title") or first, TITLE_MAX)}


def sources():
    for f in glob.glob(os.path.join(HOME, ".claude", "projects", "*", "*.jsonl")):
        yield "claude", f
    for f in glob.glob(os.path.join(HOME, ".codex", "sessions", "*", "*", "*", "*.jsonl")):
        yield "codex", f


def codex_names():
    path = os.path.join(HOME, ".codex", "session_index.jsonl")
    if not os.path.exists(path):
        return {}
    return {d["id"]: d["thread_name"] for d in records(path) if d.get("id") and d.get("thread_name")}


def cmd_list():
    try:
        with open(CACHE) as f:
            cache = json.load(f)
        files = cache["files"] if cache.get("v") == CACHE_VERSION else {}
    except (OSError, ValueError, KeyError, AttributeError):
        files = {}
    fresh, sessions = {}, []
    for agent, path in sources():
        try:
            st = os.stat(path)
        except OSError:
            continue
        stamp = [int(st.st_mtime * 1000), st.st_size]
        hit = files.get(path)
        if hit and hit["stamp"] == stamp:
            entry = hit["session"]
        else:
            try:
                entry = index(agent, path)
            except Exception:  # one unreadable transcript never hides the rest
                entry = None
        fresh[path] = {"stamp": stamp, "session": entry}
        if entry:
            sessions.append(entry)
    try:
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with open(CACHE + ".tmp", "w") as f:
            json.dump({"v": CACHE_VERSION, "files": fresh}, f)
        os.replace(CACHE + ".tmp", CACHE)
    except OSError:
        pass
    names = codex_names()  # Codex renames live outside the transcript, so not cached
    for s in sessions:
        if s["agent"] == "codex" and s["id"] in names:
            s["title"] = oneline(names[s["id"]], TITLE_MAX)
    return sorted(sessions, key=lambda s: s["updated"], reverse=True)


def cmd_show(agent, path):
    out = []
    for role, text, ts in READERS[agent](path):
        if role == "meta":
            continue
        text = clip(text.strip(), TEXT_MAX)
        if role == "tool" and out and out[-1]["role"] == "tool":
            out[-1]["text"] += "\n" + text  # a burst of tool calls reads as one block
        elif text:
            out.append({"role": role, "text": text, "time": ts})
    return {"total": len(out), "messages": out[-SHOW_MAX:]}


if __name__ == "__main__":
    args = sys.argv[1:]
    if args == ["list"]:
        result = cmd_list()
    elif len(args) == 3 and args[0] == "show" and args[1] in READERS:
        result = cmd_show(args[1], args[2])
    else:
        sys.exit(__doc__)
    json.dump(result, sys.stdout, ensure_ascii=False, separators=(",", ":"))
