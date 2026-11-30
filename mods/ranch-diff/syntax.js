// Light syntax colours, from one line at a time (a diff starts mid-file). No app imports.

const STRING = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|` + "`(?:\\\\.|[^`\\\\])*`";
const NUMBER = String.raw`\b(?:0[xob][0-9a-f_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:e[+-]?\d[\d_]*)?)\b`;
const SLASH = String.raw`\/\/.*|\/\*.*?(?:\*\/|$)`, BLOCK = String.raw`\/\*.*?(?:\*\/|$)`, HASH = "#.*";
const COMMON = "as break case catch class const continue default do else enum export extends false finally for foreach from function if import in let new null private public return static super switch this throw true try type undefined var void while yield";

// SQL keywords match in any case; the rest exactly.
const grammar = (comment, words, endings) => ({
  pattern: new RegExp(`(${comment})|(${STRING})|(${NUMBER})|([a-z_][a-z0-9_]*)`, "gi"),
  words: new Set(words.split(" ")), fold: endings === "sql",
});

const byEnding = new Map();
for (const [comment, words, endings] of [
  [SLASH, COMMON + " async await interface implements instanceof of readonly require use namespace struct fn func go defer mut pub match impl self", "js jsx ts tsx mjs cjs mts cts java kt cs go rs c cc cpp h hpp swift dart vue svelte"],
  [SLASH + "|#(?!\\[).*", COMMON + " abstract array echo endif final isset namespace parent self unset use", "php phtml"],
  [HASH, COMMON + " and async await def elif end except fi lambda None not or pass print raise require then with", "py rb sh bash zsh fish pl"],
  [BLOCK, "important inherit initial revert unset", "css scss less"],
  [HASH, "true false null yes no", "yml yaml toml ini"],
  [SLASH, "true false null", "json jsonc"],
  ["<!--.*?(?:-->|$)", "", "html htm xml svg"],
  ["--.*|" + BLOCK, "alter and as by create delete distinct drop exists from group insert into join limit not null on order select table union update values where", "sql"],
]) {
  const g = grammar(comment, words, endings);
  for (const e of endings.split(" ")) byEnding.set(e, g);
}

export const language = (path) => byEnding.get(path.split(".").pop().toLowerCase()) ?? null;

// [{ start, end, tone: "comment" | "string" | "number" | "keyword" }]
export function spans(text, g) {
  const out = [];
  for (const m of text.matchAll(g.pattern)) {
    const tone = m[1] ? "comment" : m[2] ? "string" : m[3] ? "number" : g.words.has(g.fold ? m[0].toLowerCase() : m[0]) ? "keyword" : null;
    if (tone) out.push({ start: m.index, end: m.index + m[0].length, tone });
  }
  return out;
}

// The line cut where a tone or a word mark starts or ends: [{ text, tone, marked }], or null
// when there is nothing to colour.
export function pieces(text, marks, tones) {
  if (!tones.length && !marks?.length) return null;
  const cuts = [...new Set([0, text.length, ...(marks ?? []).flat(), ...tones.flatMap((t) => [t.start, t.end])])].sort((a, b) => a - b);
  const out = [];
  let t = 0, m = 0;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const start = cuts[i];
    while (tones[t]?.end <= start) t++;
    while (marks?.[m]?.[1] <= start) m++;
    out.push({ text: text.slice(start, cuts[i + 1]), tone: tones[t]?.start <= start ? tones[t].tone : null, marked: marks?.[m]?.[0] <= start });
  }
  return out;
}
