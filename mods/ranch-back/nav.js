// Pure navigation-step logic for ranch-back (tested in nav.test.mjs).

export const MAX_STEPS = 100;

export const sameTab = (a, b) => a.space === b.space && a.tab === b.tab;

export function tabExists(step, available) {
  const space = available.find((s) => s.id === step.space);
  return Boolean(space && space.tabs.some((t) => t.id === step.tab));
}

/** Nearest step in `direction` (−1 back, +1 forward) whose tab still exists and isn't the current step. */
export function nextIndex(steps, from, direction, available) {
  const current = steps[from];
  for (let i = from + direction; i >= 0 && i < steps.length; i += direction) {
    const step = steps[i];
    if (tabExists(step, available) && !(current && sameTab(step, current))) return i;
  }
  return null;
}

/** New branch after the current index, with length cap. */
export function appendStep(steps, index, step, max = MAX_STEPS) {
  const out = steps.slice(0, index + 1);
  out.push(step);
  if (out.length > max) out.shift();
  return { steps: out, index: out.length - 1 };
}