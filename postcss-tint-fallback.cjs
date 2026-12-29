/**
 * Gives every Tailwind tint (`bg-error/10`, `border-brand/30`…) a real
 * see-through fallback for browsers without `color-mix()`.
 *
 * Why: Tailwind v4 writes a tint as `color-mix(in oklab, var(--error) 10%,
 * transparent)` and, for a browser that lacks `color-mix()` (iOS before 16.2),
 * a fallback of the SOLID token — `background-color: var(--error)`. On those
 * phones the logout button was a red block with red text on it, and
 * `bg-foreground/4` was solid near-black (owner, 2026-12-29).
 *
 * How: the build already gives every token a hex value before its `lab()`
 * upgrade (`--error: #e40014`). For each tint the CSS uses, this adds a token
 * with the alpha written into the hex (`--tint-error-10: #e400141a`) in every
 * rule that sets the colour — `:root`, `.dark`, anything else — so it follows
 * the theme. Then the fallback line points at it. A browser with `color-mix()`
 * still uses the `@supports` line and sees no change.
 *
 * Runs after `@tailwindcss/postcss` (see `postcss.config.mjs`). No import of
 * `postcss` itself: it is not a direct dependency, and the node API is enough.
 */

const MIX = /color-mix\(in oklab, var\(--([\w-]+)\) ([\d.]+)%, transparent\)/g;
const SUPPORTS = 'color: color-mix(in lab, red, red)';

function tintName(token, percent) {
  return `--tint-${token}-${String(percent).replace('.', '_')}`;
}

/**
 * The colour at `percent` of its own alpha, or null if it is not a plain colour.
 * Takes `oklch(L C H)`, `oklch(L C H / A)` and hex; Tailwind hands over the
 * tokens as written in globals.css, before the build turns them into hex.
 */
function withAlpha(value, percent) {
  const ok = /^oklch\(\s*([^/)]+?)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/i.exec(value);
  if (ok) {
    const base = ok[2] === undefined ? 1 : Number(ok[2]) / (ok[3] ? 100 : 1);
    const a = Math.round(base * percent * 100) / 10000;
    return `oklch(${ok[1]} / ${a})`;
  }
  if (!/^#[0-9a-f]{3,8}$/i.test(value)) return null;
  let h = value.slice(1).toLowerCase();
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  if (h.length !== 6 && h.length !== 8) return null;
  const base = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
  const a = Math.round(base * (percent / 100) * 255);
  return `#${h.slice(0, 6)}${a.toString(16).padStart(2, '0')}`;
}

function insideSupports(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === 'atrule' && p.name === 'supports') return true;
  }
  return false;
}

/** @type {import('postcss').PluginCreator<void>} */
module.exports = () => ({
  postcssPlugin: 'tint-fallback',
  OnceExit(root) {
    // 1. Which tints are used: token → set of percents.
    const used = new Map();
    root.walkDecls((d) => {
      for (const m of d.value.matchAll(MIX)) {
        if (!used.has(m[1])) used.set(m[1], new Set());
        used.get(m[1]).add(m[2]);
      }
    });
    if (used.size === 0) return;

    // 2. Define each tint wherever its token gets a plain value. A token that
    //    is another token (`--x: var(--y)`) gets the matching tint of that one.
    //    Repeats until nothing new is wanted, because a reference can point at
    //    a token declared earlier in the file.
    const tokens = [];
    root.walkDecls((d) => {
      if (d.prop.startsWith('--') && !insideSupports(d)) tokens.push(d);
    });
    const done = new Set();
    for (let changed = true; changed; ) {
      changed = false;
      for (const d of tokens) {
        const token = d.prop.slice(2);
        const percents = used.get(token);
        if (!percents) continue;
        const value = d.value.trim();
        const ref = /^var\(--([\w-]+)\)$/.exec(value);
        for (const p of percents) {
          const key = `${tokens.indexOf(d)}:${p}`;
          if (done.has(key)) continue;
          done.add(key);
          let tint = null;
          if (ref) {
            if (!used.has(ref[1])) used.set(ref[1], new Set());
            if (!used.get(ref[1]).has(p)) {
              used.get(ref[1]).add(p);
              changed = true;
            }
            tint = `var(${tintName(ref[1], p)})`;
          } else if (value === 'transparent') tint = 'transparent';
          else tint = withAlpha(value, Number(p));
          if (tint) d.cloneAfter({ prop: tintName(token, p), value: tint });
        }
      }
    }

    // 3. Point each solid fallback at its tint. Tailwind writes the fallback
    //    just before `@supports (color: color-mix(...))`: as a declaration
    //    beside the at-rule when the CSS is nested (what it hands over in dev),
    //    or as a rule with the same selector when it is flat.
    const toTint = (value) => value.replace(MIX, (_, t, p) => `var(${tintName(t, p)})`);
    const isMix = (d) => d.value.includes('color-mix(in oklab, var(--');
    root.walkAtRules('supports', (at) => {
      if (!at.params.includes(SUPPORTS)) return;
      at.each((node) => {
        if (node.type === 'decl' && isMix(node)) {
          for (let prev = at.prev(); prev; prev = prev.prev()) {
            if (prev.type === 'decl' && prev.prop === node.prop) {
              prev.value = toTint(node.value);
              break;
            }
          }
        } else if (node.type === 'rule') {
          let prev = at.prev();
          while (prev && !(prev.type === 'rule' && prev.selector === node.selector)) {
            prev = prev.type === 'atrule' && prev.name === 'supports' ? prev.prev() : null;
          }
          if (!prev) return;
          node.walkDecls((modern) => {
            if (!isMix(modern)) return;
            prev.walkDecls(modern.prop, (old) => {
              old.value = toTint(modern.value);
            });
          });
        }
      });
    });
  },
});
module.exports.postcss = true;
