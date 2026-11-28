// Arguments carry paths and text; no user data becomes shell source.
const BEGIN = `set -eu
umask 077
parent=$1
parent=\${parent%/*}
[ -n "$parent" ] || parent=/
dir=$(mktemp -d "$parent/.ranch-save.XXXXXXXX")
: > "$dir/expected"
: > "$dir/new"
printf '%s' "$dir"
`;

const APPEND = `set -eu
printf '%s' "$2" >> "$1/expected"
printf '%s' "$3" >> "$1/new"
`;

const COMMIT = `set -eu
path=$1
dir=$2
stale() { printf '%s\\n' 'File changed on disk; save refused.' >&2; exit 73; }
if [ "$3" = missing ]; then
  [ ! -e "$path" ] && [ ! -L "$path" ] || stale
  (set -C; cat "$dir/new" > "$path")
else
  [ -f "$path" ] || stale
  cmp -s "$dir/expected" "$path" || stale
  # shortcut: preserve permissions and symlinks; use a host CAS API when one becomes available.
  cat "$dir/new" > "$path"
fi
`;

const CLEAN = `set -eu
rm -f "$1/expected" "$1/new"
rmdir "$1"
`;

// Keep each argument below Unix per-argument limits, including non-ASCII text.
function piece(text, offset) {
  let end = Math.min(offset + 24000, text.length);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return text.slice(offset, end);
}

export async function saveRemote(exec, on, path, text, expected) {
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("\0")) throw new Error("Remote saving requires an absolute file path.");
  if (typeof text !== "string" || (expected !== null && typeof expected !== "string") || text.includes("\0") || expected?.includes("\0")) throw new Error("Remote saving requires text without NUL characters.");
  const call = async (script, args) => {
    const result = await exec("sh", ["-c", script, "ranch-save", ...args], { on, timeout: 30000 });
    if (result.code !== 0) {
      const error = new Error(result.stderr.trim() || `Remote save failed (exit ${result.code}).`);
      error.code = result.code;
      throw error;
    }
    return result.stdout;
  };
  const dir = await call(BEGIN, [path]);
  let committing = false;
  try {
    const base = expected ?? "";
    for (let oldAt = 0, newAt = 0; oldAt < base.length || newAt < text.length;) {
      const oldPart = piece(base, oldAt), newPart = piece(text, newAt);
      await call(APPEND, [dir, oldPart, newPart]);
      oldAt += oldPart.length; newAt += newPart.length;
    }
    committing = true;
    await call(COMMIT, [path, dir, expected === null ? "missing" : "present"]);
    committing = false;
  } catch (error) {
    if (error.code === 73) committing = false;
    if (committing) throw new Error(`${String(error)} Original snapshot and replacement retained in ${dir}`);
    throw error;
  } finally {
    // A lost connection or failed final write can mean partial data: keep its recovery copy.
    if (!committing) { try { await call(CLEAN, [dir]); } catch {} }
  }
}
