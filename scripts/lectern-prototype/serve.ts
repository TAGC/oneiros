// PROTOTYPE, throwaway. Serves the Lectern UI prototype on 127.0.0.1:4400.
// Run: bun scripts/lectern-prototype/serve.ts
// /           -> index.html
// /d1 .. /d3  -> arena candidates for variant D (d1.html .. d3.html)
const dir = new URL('./', import.meta.url);

Bun.serve({
  hostname: '127.0.0.1',
  port: 4400,
  fetch(req) {
    const name = new URL(req.url).pathname.replace(/^\//, '') || 'index';
    const file = /^(index|d[1-3])$/.test(name) ? `${name}.html` : 'index.html';
    return new Response(Bun.file(new URL(file, dir)), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  },
});

console.log('Lectern prototype on http://127.0.0.1:4400/?variant=D');
