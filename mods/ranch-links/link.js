// Cmd-click (Ctrl-click) on a file path in a terminal opens it in a ranch editor tab, at its line
// and column. What the editor can't show (binaries, folders, missing files, a terminal outside a
// tab) passes to the next handler, then to Herdr's own opener.
import { setShared, run, exec } from "herdr";
import { splitPlace, remotePath } from "./place.js";

const BINARY = /\.(png|jpe?g|gif|webp|bmp|ico|icns|tiff?|heic|avif|psd|sketch|fig|pdf|zip|gz|tgz|bz2|xz|zst|7z|rar|dmg|pkg|iso|exe|dll|so|dylib|a|o|class|jar|wasm|pyc|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|mkv|webm|wav|flac|ogg|sqlite3?|db)$/i;

export async function handleLink({ link, source }) {
  if (link.kind !== "file" || !source?.tab) return "pass";
  const own = splitPlace(link.raw);
  // Herdr's line and column cover every form but "(42,7)" and file:// URIs.
  const line = link.line ?? own.line, col = link.line ? link.column ?? null : own.col;
  const path = link.path ?? (source.machine ? remotePath(own.path, source.cwd) : null);
  if (!path || BINARY.test(path)) return "pass";
  const on = source.machine ?? null;
  try {
    if ((await exec("test", ["-f", path], { on, timeout: 5000 })).code !== 0) return "pass";
  } catch {
    return "pass";
  }
  const at = col ? col - 1 : 0;
  setShared("ranch-tabs.open", { tab: source.tab, path, on, select: line ? { line, start: at, end: at } : null, at: Date.now() });
  run("ranch-tabs.open-file");
  return "handled";
}
