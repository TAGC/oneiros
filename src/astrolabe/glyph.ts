/**
 * A star's glyph, centred on the origin. Shape carries the status, so it reads without
 * colour: a rayed star (frontier), a hollow ring (blocked), a solid disc (decided), a dashed
 * disc struck through (ruled out), a disc in a broken ring (undermined). Conflicts are red
 * and turned 45 degrees; central stars are larger; a peripheral star has a small moon and an
 * independent one a dotted orbit.
 */
import type { Role } from '../lib/questions';
import type { StarStatus } from './chart';
import { classes, el } from './svg';

export interface GlyphOptions {
  status: StarStatus;
  conflict?: boolean;
  roles?: readonly Role[];
  /** Staggers the twinkle; omit for a still glyph (key, panel). */
  number?: number;
  /** An open question in no constellation: a small warning mark, shown with constellations. */
  warn?: boolean;
}

const f = (v: number) => Number(v.toFixed(2));

/** The glyph's markup: one `g.al-glyph`, styled by `astrolabe.css`. */
export function glyphSvg({
  status,
  conflict = false,
  roles = [],
  number,
  warn = false,
}: GlyphOptions): string {
  const scale = roles.includes('central') ? 1.5 : 1;
  const twinkle =
    number === undefined
      ? undefined
      : `--tw:${f(3.2 + ((number * 37) % 100) / 33)}s;--tw-delay:-${f(((number * 53) % 100) / 20)}s`;
  const ray = 10 * scale;
  const waist = ray * 0.18;
  const rays = `M0,${-ray}L${f(waist)},${f(-waist)}L${ray},0L${f(waist)},${f(waist)}L0,${ray}L${f(-waist)},${f(waist)}L${-ray},0L${f(-waist)},${f(-waist)}Z`;
  const disc = 4 * scale;
  const ring = 4.2 * scale;
  const reach = { frontier: ray, blocked: ring, decided: disc, 'ruled-out': 5, undermined: 7.6 }[
    status
  ];
  const moon = (reach + 4) * 0.72;
  const tone = conflict ? 'al-conflict' : 'al-open';
  const half = f(ring / 2);
  const parts: string[] = [];

  if (roles.includes('independent'))
    parts.push(el('circle', { class: 'al-orbit', r: f(reach + 4) }));
  if (status === 'frontier') {
    if (twinkle)
      parts.push(
        el('circle', {
          class: classes('al-halo', conflict && 'al-halo-conflict'),
          r: f(ray * 1.5),
          style: twinkle,
        }),
      );
    parts.push(
      el('path', { class: tone, d: rays, transform: conflict ? 'rotate(45)' : undefined }),
      el('circle', { class: 'al-core', r: f(ray * 0.24) }),
    );
  }
  if (status === 'blocked') {
    parts.push(
      el('circle', { class: classes('al-ring', conflict && 'al-ring-conflict'), r: ring }),
    );
    if (conflict)
      parts.push(
        el('path', {
          class: 'al-cross',
          d: `M${-half},${-half}L${half},${half}M${half},${-half}L${-half},${half}`,
        }),
      );
  }
  if (status === 'decided' || status === 'undermined')
    parts.push(el('circle', { class: 'al-disc', r: disc }));
  if (status === 'undermined') parts.push(el('circle', { class: 'al-broken', r: 7.6 }));
  if (status === 'ruled-out')
    parts.push(
      el('circle', { class: 'al-ruled', r: 3.4 }),
      el('path', { class: 'al-slash', d: 'M-5,5L5,-5' }),
    );
  if (roles.includes('peripheral'))
    parts.push(
      el('circle', {
        class: classes('al-moon', conflict && 'al-conflict'),
        cx: f(moon),
        cy: f(-moon),
        r: 1.8,
      }),
    );
  if (warn)
    parts.push(
      el(
        'g',
        { class: 'al-warn', transform: `translate(${f(-(reach + 9))} ${f(-(reach + 7))})` },
        el('path', { class: 'al-warn-sign', d: 'M0,-5L5,4H-5Z' }),
        el('path', { class: 'al-warn-bang', d: 'M0,-1.6V1.2M0,2.6V2.7' }),
      ),
    );

  return el(
    'g',
    { class: classes('al-glyph', `al-g-${status}`, conflict && 'al-g-conflict') },
    ...parts,
  );
}
