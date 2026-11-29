# Arena notes: variant D (Cross-examination)

Design notes. Variant D of `index.html` was chosen by an arena of three candidates, built on the same brief and replaying the viva of 27 Nov 2026. The candidates (d1.html to d3.html) are in this branch's history.

## Convergence

All three independently named it "Cross-examination" and built the same core: a piece split into statements you can aim a move at (Ace Attorney's testimony and press), the three readings of #53 side by side (Great Ace Attorney's jurors), and a track showing that nothing is recorded or landed (Search for Planet X). All three rejected penalties, health bars, timers, scores and the word "objection". All three found the same bug in the shared accept dialog.

## Judging

| | Cross-judge (Opus) | Picker |
|---|---|---|
| d1 (Fable) | 21 | 3rd |
| d2 (Opus) | 25 | base |
| d3 (session model) | 26 | 2nd |

The judge recommended d3 at about 60%. The picker took d2: near-tie, smallest change to shared code, and the moves sit beside the piece above the fold. d3's lead came from vocabulary and inline accept; its free-play bug (the accept panel leaks to the next piece) and accepted pieces drawn at "Land" weighed against it. The vendor check could not run: the configured judge pool has no non-Claude model.

## Grafts onto d2

- From d3 and d1: the track holds every piece as a token at the stage it has really reached. Stale pieces sit at "Defence round"; accepted ones at "Accepted in this viva: not recorded, not landed"; "Recorded on the issue" and "Landed" stay empty. Replaces d2's separate rail.
- From d1: a preview of a move's reach before it is sent ("Refute strikes Held. Would go moot: ...").
- From d3: `j` and `k` step the aim through statements and evidence lines.
- From d3 (vocabulary): "present" dropped as a label; it is the viva's word for Claude putting a piece forward. Only "press" remains, beside "ask".
- Shared fix found by all three: the accept dialog in A, B and C no longer pre-selects the pick's confidence; confirm waits for a choice.

## Rejected

d1's optional "guess the fact-check" (unscored, but it adds a step to every move); d1's "pit" tag on the lean key; d2's "present" label; d3's inline accept panel (kept d2's dialog); Griftlands health bars, Ace Attorney penalties and Disco Elysium slots in all three.

## Kept, worth a second look

d2's "Claude's picks beside your moves" table on the Close view (Zendo). Information only, no count, but the judge thought it sits close to a tally.

## Data, not scripts

Since 28 Nov 2026 the page has no demo data. The illustrated and as-it-happened replays, the built-in pieces and the mock Shelf were removed (they are in this branch's history). The page reads theory issues from `serve.ts`: a GitHub issue number (`?issue=53`) through `gh`, or a fixture by name (`?issue=example`). The Shelf lists every `kind:theory` issue, or `fixtures/shelf.json` with `?source=fixtures`. An issue that already had a viva rebuilds its record from the viva comments: accepted, refuted and amended pieces sit at Recorded on the issue (Landed once the issue is closed as completed), stale ones wait at the defence round, and the rest come back to the viva (`?issue=example-posted`, `?issue=example-landed`). Theories parse as well as question maps: new terms (`- **_term_.**`, with `*Why no existing term fits:*` beneath), New rules, and answers (`- [ ] **#182** title`, with `*Answer:*` beneath); `?issue=theory-example`. The term and answer formats are the prototype's guess: theorise does not fix them yet. Claude's replies come from headless Claude Code: `serve.ts` runs `claude -p` with read tools only, one conversation per viva (`.sessions/<ref>.json`, gitignored), and restart starts a new one. With `?fake=1`, or with no server, they are canned placeholders. `lectern.test.ts` (part of `bun run test`) plays a viva through every move against `fixtures/example.md`, with no server.

The engine now follows the skill on stale pieces: no amend and no accept.

## Verification

- `node --check` on the page script: passes.
- d2's DOM-stub test on the merged page: steps 0 to 13 plus free play after every step, in A, B, C and D: all pass.
- In the browser: no console errors; step 6 track; `j` aiming; refute and amend reach previews; the shared accept dialog with nothing pre-selected; the Close view's track (Ablaze struck; four pieces at Defence round; Held and Side at Accepted, not landed).
