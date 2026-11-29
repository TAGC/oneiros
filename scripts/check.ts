/**
 * Content checks over the built site (`dist/`) and the sources. Run `bun run build` first.
 * Usage: bun scripts/check.ts. Exits 1 if any check fails.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES } from '../src/i18n/locale';
import { splitFrontmatter } from '../src/lib/frontmatter';
import { BASE, WIKI_DIRS } from '../src/lib/site';
import type { MarkedPage, Problem } from '../src/lib/questions/problems';

// Production mode makes the wiki index read each folder once instead of re-checking file times.
process.env.NODE_ENV = 'production';
const { WIKI_LINK } = await import('../src/lib/wiki');
const { readMarkers } = await import('../src/lib/questions/markers');
const { getQuestions } = await import('../src/lib/questions');
const { cycleProblems, issueProblems, markerProblems } =
  await import('../src/lib/questions/problems');
const { constellationProblems, getConstellations } =
  await import('../src/lib/questions/constellations');
const { wikiLinkNode } = await import('../src/lib/remark-wiki');

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const SHEET = { en: 'src/data/sheet', zh: 'src/data/sheet-zh' };
const REDLINKS = 'src/data/redlinks.json';
const FORBIDDEN = 'src/i18n/zh-forbidden.json';

// ---------------------------------------------------------------- helpers

function files(dir: string, test: (name: string) => boolean): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { recursive: true, encoding: 'utf8' })
    .filter(test)
    .sort()
    .map((f) => join(dir, f));
}

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const isPage = (f: string) => /\.mdx?$/.test(f);

function lineOf(raw: string, pattern: RegExp): number | undefined {
  const at = raw.split('\n').findIndex((l) => pattern.test(l));
  return at === -1 ? undefined : at + 1;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

function decodeFragment(hash: string): string {
  try {
    return decodeURIComponent(hash);
  } catch {
    return hash;
  }
}

// ---------------------------------------------------------------- the built site

interface Anchor {
  href: string;
  classes: string[];
  text: string;
}

interface HtmlPage {
  ids: Set<string>;
  anchors: Anchor[];
}

const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function attributes(source: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of source.matchAll(ATTR)) {
    out.set(m[1].toLowerCase(), decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''));
  }
  return out;
}

/** A small scanner for Astro's output: ids and links, ignoring scripts, styles and comments. */
function scanHtml(html: string): HtmlPage {
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const ids = new Set<string>();
  const anchors: Anchor[] = [];
  for (const m of clean.matchAll(/<([a-z][\w-]*)(\s[^>]*)?>/gi)) {
    const attrs = attributes(m[2] ?? '');
    const id = attrs.get('id');
    if (id) ids.add(id);
    if (m[1].toLowerCase() !== 'a') continue;
    if (attrs.has('name')) ids.add(attrs.get('name') as string);
    const href = attrs.get('href');
    if (href === undefined) continue;
    const start = (m.index ?? 0) + m[0].length;
    const end = clean.indexOf('</a>', start);
    const text = decodeEntities(
      clean.slice(start, end === -1 ? start : end).replace(/<[^>]*>/g, ''),
    )
      .replace(/\s+/g, ' ')
      .trim();
    anchors.push({ href, classes: (attrs.get('class') ?? '').split(/\s+/), text });
  }
  return { ids, anchors };
}

/** Site path of a built file: `dist/wiki/echo/index.html` is `/oneiros/wiki/echo/`. */
function sitePath(file: string): string {
  return `${BASE}/${file.replace(/(^|\/)index\.html$/, '$1')}`;
}

/** The built file a site path is served from, if it is inside the site. */
function builtFile(pathname: string): string | undefined {
  if (pathname !== BASE && !pathname.startsWith(`${BASE}/`)) return undefined;
  const rest = decodeFragment(pathname.slice(BASE.length + 1));
  if (rest === '' || rest.endsWith('/')) return `${rest}index.html`;
  if (/\.[a-z0-9]+$/i.test(rest)) return rest;
  return existsSync(join(DIST, rest, 'index.html')) ? `${rest}/index.html` : `${rest}.html`;
}

const pages = new Map<string, HtmlPage>();

function loadSite(): void {
  for (const file of readdirSync(DIST, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.html')) pages.set(file, scanHtml(readFileSync(join(DIST, file), 'utf8')));
  }
}

/** Where in the sources a site URL is written as a wiki link: `file:line` strings. */
let linkIndex: Map<string, string[]> | undefined;

function sourcesLinkingTo(url: string): string[] {
  if (!linkIndex) {
    linkIndex = new Map();
    const add = (key: string, where: string) => {
      const list = linkIndex!.get(key) ?? [];
      if (!list.includes(where)) list.push(where);
      linkIndex!.set(key, list);
    };
    for (const locale of LOCALES) {
      for (const file of files(WIKI_DIRS[locale], isPage)) {
        const slug = file.replace(/^.*\/|\.mdx?$/g, '');
        read(file)
          .split('\n')
          .forEach((line, i) => {
            for (const m of line.matchAll(WIKI_LINK)) {
              for (const page of [undefined, slug]) {
                const node = wikiLinkNode(m[1], page, locale) as { url: string };
                add(node.url, `${file}:${i + 1}`);
              }
            }
          });
      }
    }
  }
  return linkIndex.get(url) ?? [];
}

function listPages(from: string[], max = 3): string {
  const shown = from.slice(0, max).map(sitePath).join(', ');
  return from.length > max ? `${shown} and ${from.length - max} more` : shown;
}

function checkSectionLinks(): Problem[] {
  const broken = new Map<string, { reason: string; from: string[] }>();
  for (const [file, page] of pages) {
    const base = new URL(sitePath(file), 'https://site.invalid');
    for (const a of page.anchors) {
      if (a.classes.includes('new')) continue;
      const target = new URL(a.href, base);
      if (target.origin !== base.origin) continue;
      const built = builtFile(target.pathname);
      if (!built) continue;
      let reason: string | undefined;
      const targetPage = pages.get(built);
      if (!targetPage && !existsSync(join(DIST, built))) {
        reason = `no page at ${target.pathname}`;
      } else if (target.hash.length > 1 && targetPage) {
        const id = decodeFragment(target.hash.slice(1));
        if (id !== 'top' && !targetPage.ids.has(id)) {
          reason = `no id "${id}" on ${target.pathname}`;
        }
      }
      if (!reason) continue;
      const key = target.pathname + target.hash;
      const entry = broken.get(key) ?? { reason, from: [] };
      if (!entry.from.includes(file)) entry.from.push(file);
      broken.set(key, entry);
    }
  }
  const problems: Problem[] = [];
  for (const [url, { reason, from }] of broken) {
    const sources = sourcesLinkingTo(url);
    problems.push({
      where: sources.length ? sources.join(', ') : listPages(from),
      message: reason,
      detail: [`linked from ${listPages(from)}`],
    });
  }
  return problems;
}

function checkRedLinks(): Problem[] {
  const allowed = JSON.parse(read(REDLINKS)) as Record<string, string>;
  const seen = new Map<string, string[]>();
  for (const [file, page] of pages) {
    for (const a of page.anchors) {
      if (!a.classes.includes('new')) continue;
      const pathname = new URL(a.href, 'https://site.invalid').pathname;
      const slug = decodeFragment(/\/wiki\/([^/]+)\/?$/.exec(pathname)?.[1] ?? pathname);
      const list = seen.get(slug) ?? [];
      if (!list.includes(file)) list.push(file);
      seen.set(slug, list);
    }
  }
  const problems: Problem[] = [];
  for (const [slug, from] of seen) {
    if (slug in allowed) continue;
    const hrefs = [`${BASE}/wiki/${slug}/`, `${BASE}/zh/wiki/${encodeURIComponent(slug)}/`];
    const sources = hrefs.flatMap(sourcesLinkingTo);
    problems.push({
      where: sources.length ? sources.join(', ') : listPages(from),
      message: `red link to "${slug}", which has no page and is not in ${REDLINKS}`,
      detail: [`shown on ${listPages(from)}`],
    });
  }
  for (const slug of Object.keys(allowed)) {
    const written = ['.md', '.mdx'].some((ext) => existsSync(join(ROOT, WIKI_DIRS.en, slug + ext)));
    if (written) {
      problems.push({
        where: REDLINKS,
        message: `"${slug}" now has a page; remove it from the allowlist`,
      });
    } else if (!seen.has(slug)) {
      problems.push({
        where: REDLINKS,
        message: `nothing links to "${slug}" any more; remove it from the allowlist`,
      });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- English style

function checkEnglishStyle(): Problem[] {
  const targets = [
    ...files(WIKI_DIRS.en, isPage),
    ...files(SHEET.en, (f) => f.endsWith('.json')),
    'README.md',
    ...files('docs', isPage),
  ];
  const problems: Problem[] = [];
  for (const file of targets) {
    read(file)
      .split('\n')
      .forEach((line, i) => {
        for (const m of line.matchAll(/—|(?<=^|\s)–(?=\s|$)/g)) {
          const col = (m.index ?? 0) + 1;
          const what = m[0] === '—' ? 'em dash' : 'spaced en dash used as a dash';
          const from = Math.max(0, col - 30);
          problems.push({
            where: `${file}:${i + 1}:${col}`,
            message: `${what}: "${line.slice(from, col + 30).trim()}"`,
          });
        }
      });
  }
  return problems;
}

// ---------------------------------------------------------------- edit history

/**
 * Phrases that report an edit to the wiki's own text instead of stating the
 * design. Each names a piece of text (row, word, phrase), so game mechanics
 * such as "the bead is removed" pass.
 */
const TEXT_PIECE = '(?:row|column|line|word|phrase|clause|sentence|note|entry|name)s?';
const EDIT_HISTORY = {
  en: new RegExp(
    `\\b${TEXT_PIECE}\\b[^.;:]{0,40}?\\b(?:is|are|was|were|has been|have been)(?: now)? (?:dropped|removed|deleted|cut)(?![-\\w])`,
    'gi',
  ),
  zh: /(?:行|列|词|句|条目|名称)[^。；：]{0,8}已(?:删去|删除|移除|去掉|删掉)/g,
};

function checkEditHistory(): Problem[] {
  const problems: Problem[] = [];
  for (const locale of LOCALES) {
    const targets = [
      ...files(WIKI_DIRS[locale], isPage),
      ...files(SHEET[locale], (f) => f.endsWith('.json')),
    ];
    for (const file of targets) {
      read(file)
        .split('\n')
        .forEach((line, i) => {
          for (const m of line.matchAll(EDIT_HISTORY[locale])) {
            const col = (m.index ?? 0) + 1;
            const from = Math.max(0, col - 30);
            problems.push({
              where: `${file}:${i + 1}:${col}`,
              message:
                `edit history "${m[0]}": "${line.slice(from, col + 30).trim()}". ` +
                'State the current design only; record what changed in the commit and the issue answer comment.',
            });
          }
        });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- designer mentions

const DESIGNER = { en: /designer/i, zh: /设计者|设计师/ };

/** Pages that hold only undecided ideas, so they may name the designer anywhere. */
const OPEN_PAGES: Record<string, string> = {
  'parked-topics': 'Ideas flagged to discuss later; nothing on it is decided.',
  'other-ideas': 'Ideas liked but not worked through; nothing on it is decided.',
};

/** A page's paragraphs (runs of non-blank lines), with code fences left out. */
function paragraphs(lines: string[]): { start: number; lines: string[] }[] {
  const out: { start: number; lines: string[] }[] = [];
  let fenced = false;
  let current: { start: number; lines: string[] } | undefined;
  lines.forEach((line, i) => {
    const fence = /^\s*(?:```|~~~)/.test(line);
    if (fence) fenced = !fenced;
    if (fence || fenced || line.trim() === '') {
      current = undefined;
      return;
    }
    if (!current) out.push((current = { start: i, lines: [] }));
    current.lines.push(line);
  });
  return out;
}

const isMarker = (p: { lines: string[] }) => /^> \[!ISSUE \d+\]/.test(p.lines[0]);

/**
 * Settled design never names the designer. A page may name them only in an
 * `[!ISSUE N]` marker's paragraph or the paragraph just before or after it,
 * or on an open page.
 */
function checkDesignerMentions(): Problem[] {
  const problems: Problem[] = [];
  for (const locale of LOCALES) {
    for (const file of files(WIKI_DIRS[locale], isPage)) {
      const slug = file.replace(/^.*\//, '').replace(/\.mdx?$/, '');
      if (slug in OPEN_PAGES) continue;
      const paras = paragraphs(read(file).split('\n'));
      paras.forEach((para, k) => {
        if ([paras[k - 1], para, paras[k + 1]].some((p) => p && isMarker(p))) return;
        para.lines.forEach((line, j) => {
          const m = DESIGNER[locale].exec(line);
          if (!m) return;
          const col = m.index + 1;
          problems.push({
            where: `${file}:${para.start + j + 1}:${col}`,
            message:
              `names the designer in settled design: "${line.slice(Math.max(0, col - 30), col + 30).trim()}". ` +
              'State the rule itself; name the designer only next to an [!ISSUE N] marker.',
          });
        });
      });
    }
    for (const file of files(SHEET[locale], (f) => f.endsWith('.json'))) {
      read(file)
        .split('\n')
        .forEach((line, i) => {
          if (DESIGNER[locale].test(line))
            problems.push({
              where: `${file}:${i + 1}`,
              message: 'sheet data names the designer; state the rule itself.',
            });
        });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- question markers

/** Every page in both locales with its markers, for the question checks. */
function markedPages(): MarkedPage[] {
  return LOCALES.flatMap((locale) =>
    files(WIKI_DIRS[locale], isPage).map((file) => {
      const raw = read(file);
      return {
        file,
        locale,
        slug: file.replace(/^.*\/|\.mdx?$/g, ''),
        status: splitFrontmatter(raw).data.status,
        ...readMarkers(raw),
      };
    }),
  );
}

// ---------------------------------------------------------------- page status

/**
 * A Chinese page carries the same status as its English page. (Certainty and Dogma pages
 * holding markers are checked with the questions.)
 */
function checkStatus(): Problem[] {
  const problems: Problem[] = [];
  const english = new Map<string, unknown>();
  for (const locale of LOCALES) {
    for (const file of files(WIKI_DIRS[locale], isPage)) {
      const raw = read(file);
      const { status } = splitFrontmatter(raw).data;
      const slug = file.replace(/^.*\//, '').replace(/\.mdx?$/, '');
      if (locale === 'en') english.set(slug, status);
      else if (english.has(slug) && english.get(slug) !== status)
        problems.push({
          where: file,
          message: `status ${String(status)} differs from the English page's ${String(english.get(slug))}`,
        });
    }
  }
  return problems;
}

function checkPageParity(): Problem[] {
  const problems: Problem[] = [];
  const en = files(WIKI_DIRS.en, isPage);
  const zh = new Set(files(WIKI_DIRS.zh, isPage));
  const slugOf = (f: string) => f.replace(/^.*\/|\.mdx?$/g, '');
  const zhSlugs = new Map([...zh].map((f) => [slugOf(f), f]));
  for (const enFile of en) {
    const zhFile = enFile.replace(WIKI_DIRS.en, WIKI_DIRS.zh);
    if (!zh.has(zhFile)) {
      const other = zhSlugs.get(slugOf(enFile));
      problems.push({
        where: other ?? zhFile,
        message: other ? `extension differs from ${enFile}` : `missing Chinese page for ${enFile}`,
      });
      continue;
    }
    const enRaw = read(enFile);
    const zhRaw = read(zhFile);
    const enData = splitFrontmatter(enRaw).data;
    const zhData = splitFrontmatter(zhRaw).data;
    for (const key of ['kind', 'area', 'navbox']) {
      const want = enData[key];
      const got = zhData[key];
      if (JSON.stringify(want) === JSON.stringify(got)) continue;
      const line = lineOf(zhRaw, new RegExp(`^${key}:`)) ?? 1;
      problems.push({
        where: `${zhFile}:${line}`,
        message: `${key} is ${JSON.stringify(got) ?? 'missing'}, English has ${JSON.stringify(want) ?? 'none'}`,
      });
    }
  }
  const enSlugs = new Set(en.map(slugOf));
  for (const zhFile of zh) {
    if (!enSlugs.has(slugOf(zhFile))) {
      problems.push({ where: zhFile, message: 'no English page with this file name' });
    }
  }
  return problems;
}

interface SheetJson {
  name?: string;
  blocks: (
    | { type: 'table'; header: unknown[]; rows: unknown[][] }
    | { type: 'notes'; items: unknown[] }
  )[];
}

function checkSheetParity(): Problem[] {
  const problems: Problem[] = [];
  for (const zhFile of files(SHEET.zh, (f) => f.endsWith('.json'))) {
    const enFile = zhFile.replace(SHEET.zh, SHEET.en);
    if (!existsSync(join(ROOT, enFile))) {
      problems.push({ where: zhFile, message: `no English tab ${enFile}` });
      continue;
    }
    const en = JSON.parse(read(enFile)) as SheetJson;
    const zh = JSON.parse(read(zhFile)) as SheetJson;
    const report = (message: string) => problems.push({ where: zhFile, message });
    if (zh.blocks.length !== en.blocks.length) {
      report(`${zh.blocks.length} blocks, English has ${en.blocks.length}`);
    }
    en.blocks.forEach((enBlock, b) => {
      const zhBlock = zh.blocks[b];
      if (!zhBlock) return;
      if (zhBlock.type !== enBlock.type) {
        report(`block ${b + 1} is ${zhBlock.type}, English is ${enBlock.type}`);
        return;
      }
      if (enBlock.type === 'notes' && zhBlock.type === 'notes') {
        if (zhBlock.items.length !== enBlock.items.length) {
          report(
            `block ${b + 1} has ${zhBlock.items.length} notes, English has ${enBlock.items.length}`,
          );
        }
        return;
      }
      if (enBlock.type !== 'table' || zhBlock.type !== 'table') return;
      if (zhBlock.header.length !== enBlock.header.length) {
        report(
          `block ${b + 1} header has ${zhBlock.header.length} cells, English has ${enBlock.header.length}`,
        );
      }
      if (zhBlock.rows.length !== enBlock.rows.length) {
        report(
          `block ${b + 1} has ${zhBlock.rows.length} rows, English has ${enBlock.rows.length}`,
        );
      }
      enBlock.rows.forEach((row, r) => {
        const zhRow = zhBlock.rows[r];
        if (zhRow && zhRow.length !== row.length) {
          report(
            `block ${b + 1} row ${r + 1} has ${zhRow.length} cells, English has ${row.length} (English row starts "${String(row[0] ?? '')}")`,
          );
        }
      });
    });
  }
  return problems;
}

// ---------------------------------------------------------------- Chinese terms

interface ForbiddenTerm {
  term: string;
  preferred: string;
  note?: string;
  allow?: string[];
}

/** True if the match at `at` sits inside one of the allowed longer strings. */
function allowedAt(line: string, at: number, term: string, allow: string[]): boolean {
  return allow.some((context) => {
    for (let k = context.indexOf(term); k !== -1; k = context.indexOf(term, k + 1)) {
      if (at - k >= 0 && line.startsWith(context, at - k)) return true;
    }
    return false;
  });
}

function checkChineseTerms(): Problem[] {
  const { terms } = JSON.parse(read(FORBIDDEN)) as { terms: ForbiddenTerm[] };
  const targets = [...files(WIKI_DIRS.zh, isPage), ...files(SHEET.zh, (f) => f.endsWith('.json'))];
  const problems: Problem[] = [];
  for (const file of targets) {
    read(file)
      .split('\n')
      .forEach((line, i) => {
        for (const entry of terms) {
          for (
            let at = line.indexOf(entry.term);
            at !== -1;
            at = line.indexOf(entry.term, at + 1)
          ) {
            if (allowedAt(line, at, entry.term, entry.allow ?? [])) continue;
            const note = entry.note ? `; ${entry.note}` : '';
            problems.push({
              where: `${file}:${i + 1}:${at + 1}`,
              message: `${entry.term}: use ${entry.preferred}${note}`,
              detail: [`"${line.slice(Math.max(0, at - 12), at + entry.term.length + 12).trim()}"`],
            });
          }
        }
      });
  }
  return problems;
}

// ---------------------------------------------------------------- runner

const CHECKS: [string, () => Problem[] | Promise<Problem[]>][] = [
  ['Section links', checkSectionLinks],
  ['Red links', checkRedLinks],
  ['English style', checkEnglishStyle],
  ['Edit history', checkEditHistory],
  ['Designer mentions', checkDesignerMentions],
  ['Chinese page parity', checkPageParity],
  ['Chinese sheet parity', checkSheetParity],
  ['Chinese terms', checkChineseTerms],
  ['Page status', checkStatus],
  ['Question markers', () => markerProblems(getQuestions(), markedPages())],
  ['Question issues', () => issueProblems(getQuestions())],
  ['Question cycles', () => cycleProblems(getQuestions())],
  ['Constellations', () => constellationProblems(getConstellations())],
];

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ is missing: run `bun run build` first.');
  process.exit(1);
}

const started = performance.now();
loadSite();
const loaded = performance.now();
console.log(`Read ${pages.size} built pages in ${Math.round(loaded - started)} ms\n`);

let failures = 0;
for (const [name, run] of CHECKS) {
  const t = performance.now();
  const problems = await run();
  const ms = Math.round(performance.now() - t);
  failures += problems.length;
  const status = problems.length ? `FAIL (${problems.length})` : 'ok';
  console.log(`${name}: ${status}, ${ms} ms`);
  for (const p of problems) {
    console.log(`  ${p.where}: ${p.message}`);
    for (const d of p.detail ?? []) console.log(`      ${d}`);
  }
}

const total = Math.round(performance.now() - started);
console.log(`\n${failures ? `${failures} problem(s)` : 'All checks passed'} in ${total} ms`);
process.exit(failures ? 1 : 0);
