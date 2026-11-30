export const DEFAULT_SIZE = 13;
export const SIZE_KEY = "ranch-editor.size";
export const FORMAT_ON_SAVE_KEY = "ranch-editor.format-on-save";

// Kinds Prettier supports without extra plugins (same set as file-editor).
export const PRETTIER_KINDS = /\.(m?[jt]sx?|c[jt]s|json5?|jsonc|css|scss|less|html?|vue|md|markdown|mdx|ya?ml|graphql|gql|hbs|handlebars)$/i;

export function prettierKinds(path) {
  return PRETTIER_KINDS.test(path);
}

export function editorSize(readShared) {
  const size = Number(readShared(SIZE_KEY));
  return size >= 8 && size <= 32 ? size : DEFAULT_SIZE;
}

export function clampSize(size) {
  return Math.max(8, Math.min(32, size));
}

// $1 path, $2 text; prints formatted stdout. Walks up for node_modules/.bin/prettier, else PATH, else npx.
export const PRETTIER_SHELL = `f="$1"; d=$(dirname "$f"); p=
while :; do [ -x "$d/node_modules/.bin/prettier" ] && p="$d/node_modules/.bin/prettier" && break; [ "$d" = / ] && break; d=$(dirname "$d"); done
[ -z "$p" ] && command -v prettier >/dev/null 2>&1 && p=prettier
cd "$(dirname "$f")" || exit 1
printf %s "$2" | if [ -n "$p" ]; then "$p" --stdin-filepath "$f"; else npx --yes prettier@3 --stdin-filepath "$f"; fi`;

export async function formatWithPrettier(exec, path, text, on) {
  const r = await exec("sh", ["-c", PRETTIER_SHELL, "sh", path, text], { on: on ?? null, timeout: 60000 });
  if (r.code) {
    const message = (r.stderr || r.stdout || `prettier exited ${r.code}`).trim().split("\n").slice(0, 4).join("\n");
    throw new Error(message);
  }
  return r.stdout;
}