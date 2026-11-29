/**
 * SVG markup as strings, for the parts of the Astrolabe that other pages draw too (Lectern's
 * Shelf). The Astro components render these strings, so there is one drawing of each mark.
 */

/** An attribute value; `undefined`, `null` and `false` leave the attribute out. */
type Value = string | number | false | null | undefined;

/** Text or an attribute value made safe for markup. */
export function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Class names joined, falsy ones dropped; `undefined` when none are left. */
export function classes(...names: (string | false | null | undefined)[]): string | undefined {
  const kept = names.filter(Boolean);
  return kept.length ? kept.join(' ') : undefined;
}

/**
 * One element. `children` are markup already: pass text through `esc` first. With no children
 * the element is written self-closed.
 */
export function el(name: string, attrs: Record<string, Value> = {}, ...children: string[]): string {
  const list = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => ` ${k}="${esc(v as string | number)}"`)
    .join('');
  const inner = children.join('');
  return inner ? `<${name}${list}>${inner}</${name}>` : `<${name}${list}/>`;
}
