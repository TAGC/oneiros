# Lectern: a local desk for theories and vivas

Claude's proposal, synthesised from an arena of three independent proposals (notes at the end). Mostly built: the Shelf, the viva desk, the question map, the Close view's draft, live replies from headless Claude Code, and the sitting log (`scripts/lectern/.sessions/<ref>.log.jsonl`, beside Claude's conversation: a reload resumes both, a restart clears both). What is left:

- **Posting the record:** `draft` and `verify` (section 4, "Close and record"). The Close view shows a draft; Claude still posts with `gh` in chat.
- **The small sky** (section 3, Bill), last and optional.
- **The vocabulary test:** interface labels in one strings file, with a test against game terms used as process words (section 2, Code).
- **Skill changes** (section 5): an "On Lectern" section in the viva skill and a line in CLAUDE.md.

Replaced: the `say`, `wait` and `log` channel in section 4. Lectern now runs `claude -p` itself, one resumed conversation per viva (`serve.ts`), so no Claude Code session needs to be waiting.

## 1. Pitch

**Lectern** is a small local web page, run with `bun run lectern`, that lays a theory out as a bill you can read at a glance and turns a viva into a sitting at a desk. The designer sees every piece of the theory at once, with its marks, its costs, what rests on it and its state (accepted, amended, refuted, parked, stale, moot); makes a move with one key and their own words; and reads Claude's reply in place. Claude stays in the Claude Code session and does all the thinking: reading the pages, fact-checking, rebutting, picking. Lectern is the table between them. It settles nothing and has no way to write to GitHub.

## 2. Reads, writes, runs

**Runs:** on the designer's machine only. A Bun server bound to `127.0.0.1`, opened in the desktop app's Browser pane beside the chat (a new `.claude/launch.json` entry, so `preview_start` finds it) or in any browser. Not part of the Astro build, never deployed: theories stay off the public wiki, as `bun run pull` already keeps them.

**Reads** (a fixed path allowlist, tested; never `.chats/` or the Dream seeds):

- Theory issues (`kind:theory`) with comments and the designer's reactions, through a new read call `theories()` in `scripts/github.ts`, mirrored in `github-fake.ts`. `bun run lectern pull` writes them to a gitignored `.theories/` cache. `bun run pull` is left alone.
- The question cache, through `src/lib/questions/`, for each claimed question's title, state and constellation.
- Wiki page frontmatter (`status:`) and the files named in source lines, only to check that each quoted line is still there word for word. A miss shows as "moved since posting", a plain hint to run `/revisit-theories`, never a fact-check.

**Writes** (all local, all gitignored):

- `.viva/<issue>.jsonl`: the sitting log, append-only. Every piece shown, every move, every reply, every ruling, in order. A working file, not a record: decisions live only on the issue and the wiki. It is kept after posting, so a half-failed post can be retried, and a new `/viva` resumes from it.
- `.viva/<issue>-comment.md` and `.viva/<issue>-body.md`: drafts of the "Viva, <date>" comment and the updated body, rendered from the log.

**Never writes:** GitHub, wiki pages, sheet data, `.questions/`. Claude posts the drafts with `gh` under viva step 5, as today, after the designer's yes in chat.

**Code:** pure modules in `src/lib/theories/` (body parser, piece order, dependency graph, log rules, draft renderer), tested with `bun test`; the server and CLI in `scripts/lectern/`. The small sky reuses the Astrolabe's pure layout (`src/astrolabe/chart.ts`, `sky.ts`). Every interface label comes from one strings file, with a test that fails on any game term used for a process word (such as "hold" for park).

## 3. Views

Mockups use placeholder content only. Boxes are open on the right so marks never break a border.

### Shelf

Every theory by state. Promising means the designer's 👍, read from reactions, never a label.

```
LECTERN  Shelf                          cache 27 Nov 2026 14:02    [p] pull
==============================================================================
 OPEN
 ✧#NN1  <Fixture theory A>                        👍 promising   [v] viva
        theory · passed with corrections · 3 answers, 2 earned
        R1 R2 · 0 new terms · ✘ 1 overturns · ⚠ 2 stretches · 🔗 3 needs
        rival of ✧#NN2 · revisited 25 Nov · 1 source line moved since

 ✧#NN2  <Fixture question map B>                  unreviewed     [enter] read
        question map · 3 candidate answers · maps #NN
        rival of ✧#NN1 · posted 26 Nov · nothing moved

 CLOSED
 ✧#NN3  <Fixture theory C>      rejected   "<designer's reason>"
------------------------------------------------------------------------------
 [r] relations   rival ──   builds on ──▶   supersedes ══▶
```

### Bill

One theory, read-only. The costs and reach on top, then the pieces in viva order, each line with its mark and its word. Selecting a rule shows what falls if it is struck. Defence and Judging stay folded.

```
LECTERN  ✧#NN1 <Fixture theory A>            [Shelf] [s] sky   [v] start viva
==============================================================================
 Claude's suggestion, not a decision. Passed with corrections.
 COST   R ██ 2   terms 0   ✘ █ 1   ⚠ ██ 2   🔗 ███ 3
 REACH  earned ██ 2 (#NN #NN)   free █ 1 (#NN: the pages already say)
------------------------------------------------------------------------------
 PIECES                    │ R1  <rule text>
  rule  R1          ◀      │   ✔ from      <page> (Tenet)  "<quoted line>"
  rule  R2   🔗 R1         │   ✘ overturns <page> (Notion) "<quoted line>"
  ans   #NN  🔗 R1  earned │   why: <one line>
  ans   #NN  🔗 R2  earned │
  ans   #NN  ✔      free   │ FALLS IF R1 IS STRUCK
  ⚔     1 open objection   │   R2 ── #NN
  ❓    2 Opens             │   #NN
                           │
 > Defence (3 rounds: 7 attacks, 2 patched, 5 rebutted)    > Judging
------------------------------------------------------------------------------
 [j/k] piece   [o] open question on the dev wiki   [esc] shelf
```

`[s]` shows the claimed questions lit on a small night sky, by constellation, so the designer sees where the theory reaches.

### Question map

Candidate answers side by side on the same terms, with no pick, as theorise step 7 requires.

```
LECTERN  Question map  ✧#NN2  maps #NN <question title>
==============================================================================
 WHAT IS SETTLED   ✔ <claim> · ✔ <claim>

                  Reading A           Reading B           Reading C
 proposed by      theorycrafter       Occam, round 2      Canon, round 1
 ✘ overturns      1 <page>            none                1 <page>
 ⚠ stretches      none                2                   1
 new rules/terms  R1 / none           none / *<term>*     R1 R2 / none
 in play          <line>              <line>              <line>
 ticked           ☐                   ☐                   ☐
------------------------------------------------------------------------------
 Closing judgement (author): <120 words at most>
```

### Viva desk

The sitting. A rail of pieces across the top. On the left, the current piece as a sheet: its title, its numbered statements, its evidence lines. A **ruler** marks what the next move is aimed at: the whole piece (the title and every statement in one band), one statement, or one evidence line. Aiming never changes a row's height. At the foot of the sheet, the **aim strip** holds the moves on a line and the **bench** the rulings on the whole piece. On the right, the exchange with Claude, in order. Only the current piece takes moves.

```
LECTERN  Viva  ✧#NN1 <Fixture theory A>                         piece 3 of 7
==============================================================================
 T1 ● accepted   R1 ◆ amended   R2 ▶ now   #NN ○   #NN ◌ stale   #NN ○   ⚔1 ○
------------------------------------------------------------------------------
 NEW RULE · R2 · PIECE 3 OF 7             │ EXCHANGE ON R2
 S1  <first statement>                    │ YOU · ASK · PRESS
▌S2  <second statement>                   │   aimed at Statement 2
▌   ASK press  on statement 2             │   "<the designer's question>"
▌   <your words, kept bare>_              │ CLAUDE
▌   ⏎ send  ⇧⏎ new line  esc drop        │   ✔ <page> (Tenet): "<quoted line>"
 EVIDENCE                                 │   ❓ not said: <a step no page gives>
   ✔ from      <page> (Tenet) "<line>"    │ ┌ OFFER · REWORD S2
   🔗 needs     R1                         │ │ "<Claude's wording for S2>"
   ⚠ stretches <page> (Tenet) <how>       │ │ Claude's words, not yours yet. t take
 ↑↓ or jk slide the ruler · click drops it · 0 or esc lifts it to the whole piece
------------------------------------------------------------------------------
 on S2                  [a] ask press  [c] challenge  [w] reword  ·e· correct the evidence  [t] take offer
 rulings on all of R2   [m] amend  [l] lean  [x] refute  [y] accept  [p] park
                                                       ● Claude is listening
```

Rail glyphs: ● accepted, ◆ amended, ✕ refuted, ○ to come, ◌ stale, ‒ moot, ⏸ parked. A move that does not fit the aimed line stays in the strip, dimmed (`·e·`), with the reason as its tooltip.

**Keys.** ↑ ↓ or j k slide the ruler, a click drops it, 0 lifts it to the whole piece. On a line: a ask, c challenge, w reword, e correct the evidence, t take Claude's offer. On the whole piece: m amend, l lean, x refute, y accept, p park. r replies to Claude. Enter sends, Shift+Enter is a new line. Esc backs out one level: the slip (the aim stays), then the ruler to the whole piece. u undoes the last move or reply and U redoes it; so do Cmd+Z and Cmd+Shift+Z outside the words.

**Undo and redo.** A move made by mistake comes back off: undo drops the last move (or reply to Claude) and replays the rest of the sitting, so the piece, its aim and every state go back to where they were before it. Redo puts it back with Claude's stored reply, and asks Claude nothing. A new move clears what redo holds. Undo works after a reload and past the close, but not while Claude is reading. The source bar at the foot has an undo and a redo button, each naming what it would do. Claude hears with the next move which moves were withdrawn, and treats them as never made.

**Words in place.** No box for words until a move is chosen. Ask and challenge open a slip under the aimed line. Reword turns the statement into a diff: the old line struck, a new line under it, prefilled. Correct the evidence strikes the line and opens a slip for the reason. Amend, lean and refute open a slip above the strip, saying what would go stale or moot; park acts at once. Words with no claim in them ("yes", "do it", "reword it") on an amend, a refutation or a reword stop before they are sent: "This would record "<words>" bare." Enter again sends them anyway.

**Offers.** When Claude proposes new wording for one statement, its reply carries a line `Offer S<n>: "<words>"`, shown as an offer card in the exchange. t or a click opens the reword with those words, still editable: they become the designer's only when sent. A reword of the statement retires older offers on it.

**Replies to Claude.** r, or the reply link on one of Claude's answers, opens a slip at the foot of the exchange: "reply to Claude", on the answer it replies to. It corrects what Claude said (a misquote, a wrong page, a misread). It is not a move: the piece, a challenge waiting for a ruling, the aim and the offers stay as they are, and it never reaches the issue. When Claude was wrong, its answer begins "Corrected.": the answer it corrects is struck and dimmed, "corrected below". The sitting log keeps replies, so a reload replays them.

**After a challenge** a ribbon "Rule on R2" sits over the sheet, the strip goes, and the bench holds only the rulings: amend, refute, correct the evidence (then aim at the line it knocks out), let it stand.

**Accept** turns the bench into the four confidences, none lit, with what accepting also accepts listed above them:

```
 ACCEPT #NN  Accepting it also accepts:                         esc cancel
   🔗 needs R1          (accepted)
   ✘ overturns <page> (Tenet): "<quoted line>"
------------------------------------------------------------------------------
 how sure?   [1] Notion  [2] Tenet  [3] Certainty  [4] Dogma      ⏎ accept
```

1 to 4 lights one; Enter does nothing until one is lit. Claude's pick, if any, is grey text beside them, never lit.

On a stale piece the accept key is greyed, with "stale: one more defence round first", and the piece carries the banner "Re-expressed by Claude. Not examined."

### Close

The tally, the two lists the viva skill asks for, and the drafts, as a diff against the live issue body.

```
LECTERN  Close  ✧#NN1                                          27 Nov 2026
==============================================================================
 Accepted 2 · Amended 1 · Refuted 1 · Parked 2 · Objections in your name 0

 THE DESIGNER'S WORDS                      │ CLAUDE'S READINGS (Claude's)
   R1  "<amendment, exactly as typed>"     │   R1  <at most two lines>
   #NN "<refutation reason, as typed>"     │
 QUESTIONS STILL OPEN
   ❓ #NN: is the reason a rule to record? not answered

 DRAFT COMMENT  "Viva, 27 Nov 2026"                   [view]   draft a3f9
 DRAFT BODY     + [x] **#NN**   ~~#NN~~   R1 "Amended by the designer"
------------------------------------------------------------------------------
 Nothing is posted. Say "post" in chat; Claude posts draft a3f9 with gh.
 Land the accepted parts? Answer in chat: Claude follows resolve-open-questions.
```

## 4. A viva end to end

**Start.** The designer types `/viva NN` in chat. Claude does viva step 1 as written (pull, read the issue, the questions, the pages, the revisit check), then runs `bun run lectern open NN`. That parses the body, fixes the piece order (terms, rules, answers, candidate answers, open objections), builds the dependency graph and starts or resumes the log. The page opens in the Browser pane.

**Claude to designer.** Claude writes each message as a small JSON file and runs `bun run lectern say <file>`. The page updates live. Lectern checks the shape, not the substance. Claude writes one line in chat ("R2 up on Lectern").

**Designer to Claude.** Claude starts `bun run lectern wait NN` in the background. It blocks until the designer sends a move, then exits, printing the move and the words; Claude Code wakes Claude on that exit. Claude does the real work in the repo (pages, fact-checks, rebuttal or concession, reach), replies with `say`, and starts `wait` again. Chat is always a full fallback: a move typed there is logged with `bun run lectern log`, quoting the words exactly, so both agree. If `wait` is not running the page shows "Claude is not listening" and moves queue in the log.

**How the viva rules are kept.** Claude follows the skill; the CLI is a second lock that refuses bad log entries with a reason:

| Viva rule | Lectern guard |
| --- | --- |
| One piece at a time | `say` refuses a second piece before a move on the first; only the current piece has keys |
| Piece order | `open` fixes it; `say` takes only the next unmoved piece |
| A pick on every piece | required on every piece except a question map's candidate answers, which must carry none |
| Reply once to a challenge | a second reply is refused; the keys then offer only the designer's rulings |
| Accept carries a confidence | no confidence, no accept |
| Accepting an answer accepts its *needs* and *overturns* | listed first; a second key press confirms |
| Stale pieces cannot be accepted | a "framing" reach must name the stale pieces; accept is refused on them |
| Rulings quoted bare | stored byte for byte from the input box; Claude has no field to edit them |
| Claude's reading at most two lines | a separate field, refused over two lines or with a ✔ line lacking quote and file |
| Marks keep their words | a source line whose mark and word do not match is refused |
| What was agreed: two lists | rendered from the log, never merged |
| Moot pieces | when a refutation makes pieces moot, Claude names them; they show ‒ and are skipped |
| Nothing recorded unasked | the tool has no GitHub write call |

Lectern cannot tell whether the designer's words state something about the design. Claude decides, as the skill says, and attaches a fact-check or states "no design claim".

A move from the page reaches Claude as command output, so it counts as the designer's move on the theory only. Anything that changes the settled design or GitHub (posting, landing, closing, opening question issues, a defence round) needs the designer's words in chat.

**Close and record.** Claude gives the tally with `say`, then runs `bun run lectern draft NN`, which renders the comment and body from the log in viva step 5's shape and shows a short draft id. The designer reads them on the Close view. After the designer's yes in chat, Claude runs `bun run lectern verify NN <id>`, which refuses if the drafts changed since they were shown, then posts them with `gh` as viva step 5 says.

## 5. Skill changes

- **theorise, step 7:** give each piece an id comment in the body (`<!-- piece R1 -->`, `<!-- piece #NN -->`) and a `Posted <date>` line. Before `gh issue create`, run `bun run lectern lint <file>`; a body that does not parse is fixed first. The issue still reads well on GitHub.
- **viva:** a short "On Lectern" section: the commands above, the one-line chat note, go-aheads taken in chat only, and that every rule of steps 3 to 5 is unchanged. The skill still works without Lectern.
- **revisit-theories, step 4:** add or update a `Revisited <date>: <outcome>` line in the body, and lint after editing.
- **docs/theories.md:** no new process words. "Sitting log" is a file name, not a process word.
- **CLAUDE.md, repo map:** one line for `.theories/`, `.viva/` and the command.

## 6. Build order and testing

1. **Parser and lint.** `src/lib/theories/` reads the step 7 body and the question-map body into pieces and a dependency graph. `lectern lint` ships first: it helps the first real theory even if nothing else is built.
2. **Shelf, Bill and Question map,** read-only. Useful as soon as one theory is posted.
3. **Viva desk:** log rules, `open`, `say`, `wait`, `log`, live page.
4. **Close:** `draft` and `verify`.
5. **The small sky,** last and optional.

**Before any real theory exists:**

- **Fixtures** written strictly to the step 7 shapes (an invent-run theory, a hunch run with "The designer's words", a question map, one with an open objection, one with a struck answer, and broken variants), with placeholder text such as "Fixture rule one" and fake issue numbers. They carry no design and use no Glossary term.
- **Round trip:** parse a fixture, draft a body from an empty log, get the input back unchanged.
- **Dependency graph:** "falls if struck" for each fixture rule matches a hand-written list.
- **Log rules:** one test per row of the guard table, refused and passing.
- **Drafts:** golden tests against the viva step 5 shape; `verify` refuses a changed draft.
- **GitHub:** `theories()` in `fakeGitHub()` with theory issues and reactions; `lectern pull` tested against it, and its `writes` list stays empty.
- **Vocabulary:** the strings-file test.
- **Wake-up:** spawn `wait`, append a move, check it exits with the move.
- **Rehearsal:** with `LECTERN_FAKE=1`, the designer clicks through a fixture viva for feel while Claude replies from canned files. Nothing counts as a ruling.

`bun run verify` covers the new tests, knip and depcruise.

## 7. Risks

- **The body format drifts** and the parser breaks. Lint before every publish and revisit; a raw view of the body when parsing fails.
- **Chat and page disagree.** The log is the one working trail; chat moves are logged; the page shows each entry's source. The issue stays the source of truth.
- **Keys make yes too easy.** The pick comes after the evidence, accept is never the default, and needs and overturns are shown before the second press.
- **A key press is not a chat yes.** Moves arrive through a local file, so no GitHub write, landing or closure ever follows from one.
- **The background `wait` dies quietly.** The page shows whether Claude is listening; Claude restarts `wait` after every reply; moves queue.
- **The log mistaken for a record.** Gitignored, labelled a working file, never cited.
- **Over-building before any theory exists.** Stop after build step 2 until a real viva shows the desk is wanted.
- **Leaking private material.** A tested path allowlist in the server.

---

## Synthesis note

- **Arena:** three runners on one brief, blind to this session's earlier "Viva Desk" draft. Candidate 1 Fable (medium), candidate 2 Opus (medium), candidate 3 the session model. No dropouts. All three independently named it Lectern and chose the same core shape: local Bun page, Claude stays the voice, a parser of the step 7 body, a CLI guard table, drafts shown before posting, go-aheads in chat only. That convergence is the main evidence for the shape.
- **Cross-judge:** Opus (medium). The vendor check could not run as intended: the configured pool has no non-Claude model. Scores: C3 27, C1 27, C2 23; base C3 at about 60% confidence. Picker's own scores: C3 29, C1 28, C2 23. Agreement on the base.
- **Base:** candidate 3: most complete (Question map view, closed theories on the Shelf, Browser pane launch, "moved since posting", a tested path allowlist, rehearsal mode).
- **Grafts:**
  - from C1: the "falls if struck" panel in the Bill; no GitHub write in the tool (Claude posts with `gh`; C3's hash check kept as a local `verify`); keyboard moves; moves queue and `/viva` resumes from the log.
  - from C2: the vocabulary strings-file test; the earned-against-free REACH line.
- **Fixes to the base:** the pick rule now exempts a question map's candidate answers (C3 had contradicted itself); the Close view keeps open questions apart from Claude's readings (C1 had merged them); the log is kept after posting, so a half-failed post can be retried.
- **Rejected:** C2's clipboard-only channel (safest, but a paste per move and every piece shown twice); its design-like mockup content; C1's proposal to add "ledger" to `docs/theories.md`; a GitHub-writing `lectern post`.
