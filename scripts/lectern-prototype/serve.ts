// PROTOTYPE, throwaway. Serves the Lectern UI prototype on 127.0.0.1:4400.
// Run: bun scripts/lectern-prototype/serve.ts
// /                          -> index.html (the Shelf; ?issue=<ref> opens a viva)
// /api/issue/<ref>           -> one theory issue: a number from GitHub, or a fixture by name
// /api/theories              -> every kind:theory issue on GitHub
// /api/theories?source=fixtures -> fixtures/shelf.json instead
// Fixtures live in fixtures/: <name>.md is a theory issue body, its title in a first-line
// comment "<!-- … title: ✧ Title -->"; <name>.json is an issue with a history (state and
// comments), its body taken from the .md named by "bodyFrom".
const dir = new URL('./', import.meta.url);
const fixtures = new URL('fixtures/', dir);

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
  const body = await file.text();
  const title = body.match(/title:\s*(.+?)\s*-->/)?.[1] ?? ref;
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
    const list: { bodyFrom?: string; body?: string }[] = await Bun.file(
      new URL('shelf.json', fixtures),
    ).json();
    return Promise.all(
      list.map(async (e) => (e.bodyFrom ? { ...e, body: (await issue(e.bodyFrom)).body } : e)),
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
    }),
  );
}

Bun.serve({
  hostname: '127.0.0.1',
  port: 4400,
  async fetch(req) {
    const url = new URL(req.url);
    try {
      const ref = url.pathname.match(/^\/api\/issue\/([^/]+)$/)?.[1];
      if (ref) return json(await issue(decodeURIComponent(ref)));
      if (url.pathname === '/api/theories') {
        return json(await theories(url.searchParams.get('source')));
      }
    } catch (e) {
      return json({ error: (e as Error).message }, 404);
    }
    return new Response(Bun.file(new URL('index.html', dir)), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  },
});

console.log('Lectern prototype on http://127.0.0.1:4400/?source=fixtures');
