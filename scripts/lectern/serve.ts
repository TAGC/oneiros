// Lectern: the viva desk. Serves the page on 127.0.0.1:4400 (or $PORT).
// Run: bun run lectern (it restarts itself when the server or a module it imports changes; the
// page is read on every request, so a page edit needs only a reload).
// /                          -> index.html (the Shelf; ?issue=<ref> opens a viva)
// /favicon.svg               -> the wiki's favicon
// /astrolabe.css             -> the Astrolabe's styles, for the sky the Shelf draws
// /viewbox.js                -> the Astrolabe's pan and zoom arithmetic, for the same sky
// /icons/<status>-128.webp   -> the wiki's painted icon for a page status (Notion, Tenet, Certainty,
//                               Dogma), for an accepted piece's confidence; any other path is 404
// /api/issue/<ref>           -> one theory issue: a number from GitHub, or a fixture by name,
//                               with its pieces read through the theory format module (pieces.ts)
// /api/theories              -> every kind:theory issue on GitHub, each read the same way
// /api/theories?source=fixtures -> fixtures/shelf.json instead
// /api/sky                   -> the questions where the Astrolabe places them, and its night sky
//                               drawn, from .questions/ (sky.ts)
// POST /api/viva/<ref>/move  -> Claude's reply to one move, from headless Claude Code: { lines } or { error };
//                               wiki links and page paths in it become links to the hosted wiki (links.ts)
// POST /api/viva/<ref>/restart -> forget the viva's Claude conversation and its sitting log; the next move starts a new one
// POST /api/viva/<ref>/undo    -> take the last move off the sitting log: { undone } or { error }; Claude
//                                 hears it was withdrawn with the next move
// POST /api/viva/<ref>/redo    -> put the last undone move back, { entry } in the body: { ok } or { error }
// GET  /api/viva/<ref>/log     -> the sitting log: { moves }, each answered move with Claude's reply, in order
// $LECTERN_CLAUDE names another claude binary (a stub, for testing), and $LECTERN_SESSIONS
// another folder for the conversations.
// Fixtures live in fixtures/: <name>.md is a theory issue body, its title in a first-line
// comment "<!-- … title: ✧ Title -->"; <name>.json is an issue with a history (state and
// comments), its body taken from the .md named by "bodyFrom".
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getQuestions } from '../../src/lib/questions';
import { linkWiki } from './links';
import { readFixture, readIssue } from './pieces';
import { readSky } from './sky';

const dir = new URL('./', import.meta.url);
const fixtures = new URL('fixtures/', dir);
const repo = new URL('../../', dir).pathname;
const sessions = process.env.LECTERN_SESSIONS
  ? pathToFileURL(`${process.env.LECTERN_SESSIONS}/`)
  : new URL('.sessions/', dir);

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

async function gh(args: string[]) {
  const proc = Bun.spawn(['gh', ...args], { stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(err.trim() || `gh exited ${code}`);
  return JSON.parse(out);
}

// One theory issue, with what the page needs to rebuild its record: state, and every comment body
// (the page reads the viva comments among them).
type Issue = {
  ref: string;
  number: number | null;
  title: string;
  body: string;
  url: string | null;
  state: string;
  stateReason: string | null;
  comments: string[];
  fixture: boolean;
};

async function issue(ref: string): Promise<Issue> {
  if (/^\d+$/.test(ref)) {
    const i = await gh([
      'issue',
      'view',
      ref,
      '--json',
      'number,title,body,url,labels,state,stateReason,comments',
    ]);
    if (!i.labels.some((l: { name: string }) => l.name === 'kind:theory')) {
      throw new Error(`#${ref} is not a theory issue (no kind:theory label)`);
    }
    return {
      ref,
      number: i.number,
      title: i.title,
      body: i.body,
      url: i.url,
      state: i.state.toLowerCase(),
      stateReason: i.stateReason?.toLowerCase() || null,
      comments: i.comments.map((c: { body: string }) => c.body),
      fixture: false,
    };
  }
  if (!/^[a-z0-9-]+$/.test(ref)) throw new Error(`bad ref: ${ref}`);
  // <ref>.json: an issue with a history (state, comments), its body from "bodyFrom".
  const meta = Bun.file(new URL(`${ref}.json`, fixtures));
  if (await meta.exists()) {
    const j = await meta.json();
    const { body } = await issue(j.bodyFrom);
    return { ref, number: null, url: null, ...j, body, fixture: true };
  }
  // <ref>.md: a fresh issue body, its title in the first-line comment.
  const file = Bun.file(new URL(`${ref}.md`, fixtures));
  if (!(await file.exists())) throw new Error(`no fixture ${ref}`);
  const { title, body } = readFixture(await file.text(), ref);
  return {
    ref,
    number: null,
    title,
    body,
    url: null,
    state: 'open',
    stateReason: null,
    comments: [],
    fixture: true,
  };
}

async function theories(source: string | null) {
  if (source === 'fixtures') {
    // An entry with "bodyFrom" takes its body from that fixture's .md file.
    const list: { title: string; bodyFrom?: string; body?: string }[] = await Bun.file(
      new URL('shelf.json', fixtures),
    ).json();
    return Promise.all(
      list.map(async (e) => {
        const body = e.bodyFrom ? (await issue(e.bodyFrom)).body : (e.body ?? '');
        return { ...e, body, ...readIssue({ title: e.title, body }) };
      }),
    );
  }
  const list = await gh([
    'issue',
    'list',
    '--label',
    'kind:theory',
    '--state',
    'all',
    '--limit',
    '200',
    '--json',
    'number,title,state,stateReason,body,reactionGroups',
  ]);
  return list.map(
    (i: {
      number: number;
      title: string;
      state: string;
      stateReason: string;
      body: string;
      reactionGroups: { content: string; users: { totalCount: number } }[];
    }) => ({
      ref: String(i.number),
      number: i.number,
      title: i.title,
      state: i.state.toLowerCase(),
      stateReason: i.stateReason?.toLowerCase() || null,
      thumbs: i.reactionGroups.some((r) => r.content === 'THUMBS_UP' && r.users.totalCount > 0),
      body: i.body,
      ...readIssue(i),
    }),
  );
}

// ---------- The viva: Claude's replies from headless Claude Code. ----------
// One Claude conversation per viva, its id kept in .sessions/<ref>.json (gitignored). Claude may
// only read the repo: no shell, no edits, no web, no MCP, and nothing that would ask permission.
type Move = {
  piece: {
    id: string;
    kind: string;
    title?: string | null;
    says?: string;
    /** Its text split into statements as the page splits and numbers them, from S1. */
    statements?: string[];
    /** Its worked case, "How it plays", when it has one. */
    play?: string;
    status?: string;
    lines?: { word: string; ref?: string; text?: string }[];
  };
  move: string;
  words?: string;
  conf?: string | null;
  aim?: { label: string; text: string; line?: number } | null;
  /** The page's clock when the move was made, kept in the sitting log. */
  t?: string;
  challenged?: boolean;
  reach?: Record<string, string[]>;
  states?: Record<string, string>;
  /** Only on a reply to Claude: the answer it replies to, as the page shows it. */
  to?: { t: string; lines: string[] };
};

const READ_TOOLS = 'Read,Grep,Glob';
const DENIED =
  'Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,Agent,Read(./.chats/**),Grep(./.chats/**),Glob(./.chats/**)';
const TIMEOUT_MS = 180_000;
// One move at a time per viva: the refs with a move in hand, and the claude process answering it.
// A ref's entry settles when its move ends.
const busy = new Map<string, Promise<void>>();
const procs = new Map<string, Bun.Subprocess>();
const stopped = new WeakSet<Bun.Subprocess>();
// A restart bumps its viva's generation. A move begun before it spawns nothing and saves nothing,
// so it cannot bring back the conversation the restart forgot.
const generations = new Map<string, number>();
const generation = (ref: string) => generations.get(ref) ?? 0;

async function hold<T>(ref: string, f: () => Promise<T>): Promise<T> {
  let settle!: () => void;
  busy.set(ref, new Promise<void>((r) => (settle = r)));
  try {
    return await f();
  } finally {
    busy.delete(ref);
    settle();
  }
}

const SYSTEM = (
  ref: string,
) => `You are answering for a theory in a viva, run from Lectern, a local page. The designer sits as the final examiner; the page shows them the theory one piece at a time and sends you each move they make. Follow .claude/skills/viva/SKILL.md and docs/theories.md, with these limits:
- The theory is ${/^\d+$/.test(ref) ? `GitHub issue #${ref}` : `the fixture "${ref}" (not posted)`}; its body is in the first message. Do not run bun run pull or gh: you cannot, and need not.
- You may read the repo (the wiki pages in src/content/wiki/, src/data/, docs/, .questions/ if present) to check what the pages say. Never read .chats/.
- You record nothing, post nothing and change no file. The page tracks the pieces and their states and presents the next piece itself: reply only to the move.
- The designer's words are a ruling on the theory: quote them exactly and bare, never paraphrased.
- When you propose new wording for one statement of the current piece, write it on a line of its own, exactly: Offer S<n>: "<the words>". n is the statement's number as the move lists it (S1, S2…). At most one offer per statement in a reply. The page shows it as an offer the designer may take; the words become the designer's only if they send them.
- When the designer replies to your answer (a reply, not a move), answer them. If you were wrong, say so plainly: begin your answer with a line of its own, exactly: Corrected. Then give the corrected lines in full, in the usual marks. Offer lines work in an answer too.
- Reply in a few short lines (at most eight), plain text, no headings or tables. Start each line with its mark: ✔ from, ✘ clash, ⚠ stretch, ❓ not said, ➡️ pick. Every ✔ line carries an exact quote and its page, written as the page's wiki link and status, a colon, then the quote: [[Force]] (Tenet): "A will's total force is capped…". Never a file path. The page links the source to the hosted wiki and sets it under the quote.`;

// A reply to Claude: the designer answers Claude's answer directly. It rules on nothing.
function replyText(m: Move) {
  const p = m.piece;
  return [
    `Reply: the designer replies to your answer at ${m.to?.t ?? 'an earlier turn'}. This is not a move on the theory: it rules on nothing and changes no piece.`,
    `Your answer:\n<answer>\n${(m.to?.lines ?? []).join('\n')}\n</answer>`,
    `The designer's words, exactly:\n<words>\n${m.words ?? ''}\n</words>`,
    `Piece: ${p.id} (${p.kind}${p.status ? `, ${p.status}` : ''})${p.title ? `: ${p.title}` : ''}`,
    ...(p.statements?.length
      ? ['It says, statement by statement:', ...p.statements.map((s, i) => `  S${i + 1}: ${s}`)]
      : []),
    ...(m.challenged ? ["The designer's ruling on their challenge is still to come."] : []),
  ].join('\n');
}

function moveText(m: Move) {
  if (m.move === 'reply') return replyText(m);
  const p = m.piece;
  const lines = (p.lines ?? []).map((l) =>
    `  - ${l.word} ${l.ref ?? ''}${l.text ? `: ${l.text}` : ''}`.trimEnd(),
  );
  const reach = Object.entries(m.reach ?? {}).filter(([, ids]) => ids.length);
  return [
    `Move: ${m.move}${m.challenged ? " (the designer's ruling after your reply to their challenge)" : ''}`,
    `Piece: ${p.id} (${p.kind}${p.status ? `, ${p.status}` : ''})${p.title ? `: ${p.title}` : ''}`,
    // Numbered as the page numbers them, so an offer's S<n> names the statement the page shows.
    ...(p.statements?.length
      ? ['It says, statement by statement:', ...p.statements.map((s, i) => `  S${i + 1}: ${s}`)]
      : p.says
        ? [`It says: ${p.says}`]
        : []),
    ...(p.play ? [`How it plays: ${p.play}`] : []),
    ...(lines.length ? ['Its source lines:', ...lines] : []),
    ...(m.aim ? [`Aimed at: ${m.aim.label}: ${m.aim.text}`] : []),
    ...(m.conf ? [`Confidence: ${m.conf}`] : []),
    m.words?.trim()
      ? `The designer's words, exactly:\n<words>\n${m.words}\n</words>`
      : 'The designer gave no words.',
    ...(reach.length
      ? [
          `What the page does with this move: ${reach.map(([k, ids]) => `${k} ${ids.join(', ')}`).join('; ')}.`,
        ]
      : []),
    ...(m.states
      ? [
          `Piece states on the page: ${Object.entries(m.states)
            .map(([id, s]) => `${id} ${s}`)
            .join(', ')}.`,
        ]
      : []),
  ].join('\n');
}

const sessionFile = (ref: string) => Bun.file(new URL(`${ref}.json`, sessions));
// withdrawn: moves undone since Claude's last turn. Claude's conversation still holds them, so the
// next move tells it they were withdrawn.
type Session = { id: string; turns: number; withdrawn?: Logged[] };
async function session(ref: string): Promise<Session | null> {
  const f = sessionFile(ref);
  return (await f.exists()) ? f.json() : null;
}
async function saveSession(ref: string, s: Session) {
  await mkdir(sessions, { recursive: true });
  await Bun.write(sessionFile(ref), JSON.stringify(s, null, 2) + '\n');
}

// The sitting log: every answered move and Claude's reply, in order, one JSON line each. The page
// replays it on load, so a reload resumes the viva where Claude's conversation is. It lives
// beside the conversation and goes with it on a restart. A working file, not a record.
const logPath = (ref: string) => fileURLToPath(new URL(`${ref}.log.jsonl`, sessions));
type Logged = Pick<Move, 'move' | 'words' | 'conf' | 'aim' | 't'> & {
  piece: string;
  lines: string[];
  /** Only on a reply: the `t` of the Claude entry it answers. */
  to?: string;
};
async function readLog(ref: string): Promise<Logged[]> {
  const f = Bun.file(logPath(ref));
  if (!(await f.exists())) return [];
  return (await f.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Logged);
}
async function writeLog(ref: string, log: Logged[]) {
  await mkdir(sessions, { recursive: true });
  await writeFile(logPath(ref), log.map((e) => JSON.stringify(e) + '\n').join(''));
}
// Claude's conversation still holds the moves the designer undid: before the next move, say so.
function withdrawalNote(withdrawn: Logged[]) {
  return [
    'The designer withdrew these moves and your replies to them. Treat them as never made:',
    ...withdrawn.map((e) => `  - ${e.piece}, ${e.move}${e.words?.trim() ? `: "${e.words}"` : ''}`),
  ].join('\n');
}
const sameEntry = (a: Logged, b: Partial<Logged> | undefined) =>
  !!b &&
  a.piece === b.piece &&
  a.move === b.move &&
  (a.words ?? '') === (b.words ?? '') &&
  a.t === b.t &&
  JSON.stringify(a.lines) === JSON.stringify(b.lines);
async function undoMove(ref: string) {
  const log = await readLog(ref);
  const last = log.pop();
  if (!last) return json({ error: 'Nothing to undo' }, 409);
  await writeLog(ref, log);
  const s = await session(ref);
  if (s) await saveSession(ref, { ...s, withdrawn: [...(s.withdrawn ?? []), last] });
  return json({ undone: last });
}
async function redoMove(ref: string, entry: Partial<Logged> | undefined) {
  const s = await session(ref);
  const last = s?.withdrawn?.at(-1);
  if (!s || !last || !sameEntry(last, entry))
    return json({ error: 'That move is not the last one undone' }, 409);
  await mkdir(sessions, { recursive: true });
  await appendFile(logPath(ref), JSON.stringify(last) + '\n');
  await saveSession(ref, { ...s, withdrawn: s.withdrawn!.slice(0, -1) });
  return json({ ok: true });
}
async function logMove(ref: string, m: Move, lines: string[]) {
  const entry: Logged = {
    piece: m.piece.id,
    move: m.move,
    words: m.words ?? '',
    conf: m.conf ?? null,
    aim: m.aim ?? null,
    t: m.t,
    lines,
    ...(m.to ? { to: m.to.t } : {}),
  };
  await mkdir(sessions, { recursive: true });
  await appendFile(logPath(ref), JSON.stringify(entry) + '\n');
}

// The server may have been started from inside a Claude Code session: run claude as a fresh
// top-level CLI, not as that session's child.
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k === 'CLAUDE_CODE_OAUTH_TOKEN') continue;
    if (/^(CLAUDECODE|CLAUDE_PID|CLAUDE_CODE_|CLAUDE_AGENT_SDK_)/.test(k)) delete env[k];
  }
  return env;
}

async function claude(ref: string, args: string[], prompt: string) {
  const proc = Bun.spawn([process.env.LECTERN_CLAUDE ?? 'claude', '-p', prompt, ...args], {
    cwd: repo,
    env: cleanEnv(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  procs.set(ref, proc);
  const timer = setTimeout(() => proc.kill(), TIMEOUT_MS);
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (stopped.has(proc)) throw new Error('stopped by a restart');
    if (proc.signalCode) throw new Error(`Claude took longer than ${TIMEOUT_MS / 60000} minutes`);
    let r: { is_error?: boolean; result?: string };
    try {
      r = JSON.parse(out);
    } catch {
      throw new Error(err.trim() || out.trim() || `claude exited ${code}`);
    }
    if (r.is_error || code !== 0)
      throw new Error(r.result || err.trim() || `claude exited ${code}`);
    return r.result ?? '';
  } finally {
    clearTimeout(timer);
    if (procs.get(ref) === proc) procs.delete(ref);
  }
}

async function vivaMove(ref: string, m: Move, gen: number) {
  const current = () => {
    if (generation(ref) !== gen) throw new Error('stopped by a restart');
  };
  const flags = [
    '--output-format',
    'json',
    '--tools',
    READ_TOOLS,
    '--allowedTools',
    READ_TOOLS,
    '--disallowedTools',
    DENIED,
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    '--strict-mcp-config',
  ];
  const old = await session(ref);
  let s: Session;
  let prompt: string;
  if (old && old.turns > 0) {
    s = old;
    flags.push('--resume', s.id);
    prompt = [...(s.withdrawn?.length ? [withdrawalNote(s.withdrawn)] : []), moveText(m)].join(
      '\n\n',
    );
  } else {
    // A first turn that failed may have left a half-made conversation: start a new one.
    s = { id: crypto.randomUUID(), turns: 0 };
    current();
    await saveSession(ref, s);
    const i = await issue(ref);
    flags.push('--session-id', s.id, '--append-system-prompt', SYSTEM(ref));
    prompt = [
      `The theory: ${i.title}`,
      `<theory>\n${i.body}\n</theory>`,
      ...(i.comments.length
        ? [
            `Its comments, oldest first:\n${i.comments.map((c) => `<comment>\n${c}\n</comment>`).join('\n')}`,
          ]
        : []),
      'The viva is open and the first move follows.',
      moveText(m),
    ].join('\n\n');
  }
  current();
  const text = await claude(ref, flags, prompt);
  current();
  // Claude has now heard of the withdrawn moves.
  await saveSession(ref, { id: s.id, turns: s.turns + 1 });
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map(linkWiki);
  await logMove(ref, m, lines);
  return lines;
}

async function viva(ref: string, action: string, req: Request) {
  if (!/^\d+$/.test(ref) && !/^[a-z0-9-]+$/.test(ref))
    return json({ error: `bad ref: ${ref}` }, 400);
  if (action === 'restart') {
    generations.set(ref, generation(ref) + 1);
    const proc = procs.get(ref);
    if (proc) {
      stopped.add(proc);
      proc.kill();
    }
    // The move in hand stops at its next step; only then is the conversation forgotten, so it
    // cannot save it again.
    while (busy.has(ref)) await busy.get(ref);
    await hold(ref, async () => {
      await rm(new URL(`${ref}.json`, sessions), { force: true });
      await rm(logPath(ref), { force: true });
    });
    return json({ ok: true });
  }
  if (busy.has(ref)) return json({ error: 'Claude is still answering the last move' }, 409);
  if (action === 'undo') return hold(ref, () => undoMove(ref));
  if (action === 'redo')
    return hold(ref, async () => {
      const body = (await req.json().catch(() => null)) as { entry?: Logged } | null;
      return redoMove(ref, body?.entry);
    });
  const gen = generation(ref);
  return hold(ref, async () => {
    try {
      const m = (await req.json()) as Move;
      if (!m?.move || !m.piece?.id) return json({ error: 'a move needs a move and a piece' }, 400);
      return json({ lines: await vivaMove(ref, m, gen) });
    } catch (e) {
      return json({ error: (e as Error).message }, 502);
    }
  });
}

// Only the page this server serves may use it. Another site's page could post a move (a form
// sends no JSON), and DNS rebinding could read the replies under another host name.
function refused(req: Request, port: number) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.get('host') ?? '')) return json({ error: 'wrong host' }, 403);
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  const origin = req.headers.get('origin');
  if (origin && !hosts.some((h) => origin === `http://${h}`))
    return json({ error: 'wrong origin' }, 403);
  const type = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return json({ error: 'send application/json' }, 415);
  return null;
}

/**
 * A question issue for the card a link to it shows on hover: its English title, and its Context
 * when it has one. Theory issues are not questions.
 */
function questionCard(n: number) {
  const q = getQuestions().get(n);
  if (!q) throw new Error(`#${n} is not a question in the cache`);
  const context = (q.context ?? '')
    .split(/\n\s*\n/)
    .map((p) => linkWiki(p.replace(/\s*\n\s*/g, ' ').trim()))
    .filter(Boolean);
  return { number: q.number, title: q.title.en ?? '', context };
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.PORT ?? 4400),
  async fetch(req, srv) {
    const no = refused(req, srv.port ?? 0);
    if (no) return no;
    const url = new URL(req.url);
    const move = url.pathname.match(/^\/api\/viva\/([^/]+)\/(move|restart|undo|redo|log)$/);
    if (move && move[2] === 'log' && req.method === 'GET') {
      const ref = decodeURIComponent(move[1]);
      if (!/^\d+$/.test(ref) && !/^[a-z0-9-]+$/.test(ref))
        return json({ error: `bad ref: ${ref}` }, 400);
      return json({ moves: await readLog(ref) });
    }
    if (move && move[2] !== 'log' && req.method === 'POST')
      return viva(decodeURIComponent(move[1]), move[2], req);
    try {
      const ref = url.pathname.match(/^\/api\/issue\/([^/]+)$/)?.[1];
      if (ref) {
        const i = await issue(decodeURIComponent(ref));
        return json({ ...i, ...readIssue(i) });
      }
      if (url.pathname === '/api/theories') {
        return json(await theories(url.searchParams.get('source')));
      }
      if (url.pathname === '/api/sky') return json(readSky());
      const asked = url.pathname.match(/^\/api\/question\/(\d+)$/)?.[1];
      if (asked) return json(questionCard(Number(asked)));
    } catch (e) {
      return json({ error: (e as Error).message }, 404);
    }
    const status = url.pathname.match(/^\/icons\/(notion|tenet|certainty|dogma)-128\.webp$/)?.[1];
    if (status) {
      return new Response(Bun.file(new URL(`../../public/icons/${status}-128.webp`, dir)), {
        headers: { 'content-type': 'image/webp' },
      });
    }
    if (url.pathname === '/favicon.svg') {
      return new Response(Bun.file(new URL('../../public/favicon.svg', dir)), {
        headers: { 'content-type': 'image/svg+xml' },
      });
    }
    if (url.pathname === '/astrolabe.css') {
      return new Response(Bun.file(new URL('../../src/astrolabe/astrolabe.css', dir)), {
        headers: { 'content-type': 'text/css; charset=utf-8' },
      });
    }
    if (url.pathname === '/viewbox.js') {
      const ts = await Bun.file(new URL('../../src/astrolabe/viewbox.ts', dir)).text();
      return new Response(new Bun.Transpiler({ loader: 'ts' }).transformSync(ts), {
        headers: { 'content-type': 'text/javascript; charset=utf-8' },
      });
    }
    if (url.pathname !== '/') return new Response('Not found', { status: 404 });
    return new Response(Bun.file(new URL('index.html', dir)), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  },
});

console.log(`Lectern on http://127.0.0.1:${server.port}/`);
