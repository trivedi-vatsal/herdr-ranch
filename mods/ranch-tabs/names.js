// What a tab is called. Pure: no imports, runs under node (names.test.mjs).

// An agent's title starts with its status glyph ("✳ ", "⠋ ", "[ ! ] "): drop it, keep a leading bracket or quote.
const withoutStatus = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const looksLikePath = (s) => /^[~/]|^[A-Za-z]:\\/.test((s ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));

// tab: { name, named }; lead: the tab's agent pane, else its first ({ program, title, terminal }).
export function tabLabel(tab, lead) {
  const program = lead?.program;
  const fallback = tab.named ? tab.name : program?.name ?? "Terminal";
  // A name the person gave stays; one Herdr gave (unnamed, or the program's name) follows the agent.
  if (!program?.agent || (tab.named && tab.name !== program.name)) return fallback;
  const title = withoutStatus(lead.title);
  const useful = title && !looksLikePath(lead.title) && !title.includes("@")
    && title !== lead.terminal && title !== program.name && title.toLowerCase() !== program.key;
  return useful ? title : fallback;
}

// "src/app.ts" → "app.ts"; a plan's own file "plans/x/PLAN.md" → "x · PLAN".
export function fileTabName(path) {
  const parts = path.split("/");
  const file = parts.pop();
  const plan = /^(AUDIT|PLAN|TASKS)\.md$/.exec(file);
  return plan && parts.length ? `${parts.pop()} · ${plan[1]}` : file;
}
