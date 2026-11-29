import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commands, refusal, writes } from './question-body';

const questions = new Set([141, 142]);
const question = (n: number) => questions.has(n);

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'question-hook-'));
  writeFileSync(join(dir, 'new.json'), '{"title":"Q?","body":"…","labels":["kind:open"]}');
  writeFileSync(join(dir, 'theory.json'), '{"title":"✧ T","body":"…","labels":["kind:theory"]}');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const refuse = (command: string) => refusal(command, question, dir);

describe('splitting a shell line into commands', () => {
  test('quotes keep separators and spaces inside a word', () => {
    expect(commands(`gh issue create --title "A; B | C" --label kind:open`)).toEqual([
      ['gh', 'issue', 'create', '--title', 'A; B | C', '--label', 'kind:open'],
    ]);
  });

  test('separators, subshells and substitutions start new commands', () => {
    expect(commands('cd x && gh issue view 1; x=$(gh api y) | cat')).toEqual([
      ['cd', 'x'],
      ['gh', 'issue', 'view', '1'],
      ['x='],
      ['gh', 'api', 'y'],
      ['cat'],
    ]);
  });
});

describe('the question body guard', () => {
  test('refuses a new question issue made with gh', () => {
    for (const command of [
      'gh issue create --title "Q?" --label kind:open --body-file q.md',
      'gh issue create -t "Q?" -l kind:conflict,area:memory -b "text"',
      'gh issue create --title "A; B" --label kind:open --body x',
      'gh issue create --body "| Property | Value |" --label=kind:open',
      'gh api repos/TAGC/oneiros/issues -f title=Q -f "labels[]=kind:open"',
      'gh api -X POST repos/TAGC/oneiros/issues --input new.json',
      'gh api repos/TAGC/oneiros/issues --input - < new.json',
      `gh api graphql -f query='mutation { updateIssue(input: {id: "I_1", body: "x"}) { issue { id } } }'`,
      `gh api graphql -f query='mutation { createIssue(input: {repositoryId: "R", title: "Q", body: "x"}) { issue { id } } }'`,
    ])
      expect(refuse(command)).toContain('a new question issue');
  });

  test('refuses a question body edited with gh, however it is sent', () => {
    for (const command of [
      'gh issue edit 142 --body-file b.md',
      'gh issue edit 142 -F b.md',
      'gh issue edit --body-file b.md 142',
      'gh issue edit -R TAGC/oneiros --body=x 142',
      'gh issue edit https://github.com/TAGC/oneiros/issues/142 --body x',
      'gh issue edit 189 142 --body x',
      'cd x && gh issue edit #142 --body "new"',
      'gh api -X PATCH repos/TAGC/oneiros/issues/142 -f body=@b.md',
      'gh api repos/TAGC/oneiros/issues/142 --method PATCH -fbody=x',
      'gh api repos/TAGC/oneiros/issues/142 --method PATCH --input body.json',
      'timeout 60 gh issue edit 142 -b new',
      'echo ok; GH_REPO=TAGC/oneiros gh issue edit 142 --body new',
      'x=$(gh issue edit 142 --body new)',
      '(gh issue edit 142 --body new)',
    ])
      expect(refuse(command)).toContain('the body of question #142');
  });

  test('refuses labelling an issue a question by hand', () => {
    for (const command of [
      'gh issue edit 53 --add-label kind:open',
      'gh api repos/TAGC/oneiros/issues/53/labels -f "labels[]=kind:conflict"',
    ])
      expect(refuse(command)).toContain('#53 into a question by its label');
  });

  test('allows the publisher, reads, comments, titles, labels and other issues', () => {
    for (const command of [
      'bun run question:publish plan.yaml --issue 142 --live',
      'bun run question:read 142',
      'gh issue view 142 --comments',
      'gh api repos/TAGC/oneiros/issues/142 --jq .body',
      'gh api -X GET repos/TAGC/oneiros/issues -f labels=kind:open',
      'gh issue comment 142 --body-file answer.md',
      'gh api repos/TAGC/oneiros/issues/142/comments -f body=hi',
      'gh issue edit 189 --body-file b.md',
      'gh issue edit 142 --add-label area:memory',
      'gh issue edit 142 --add-label kind:conflict --remove-label kind:open',
      'gh issue edit 142 --title "A better title?"',
      'gh issue close 142 --reason "not planned"',
      'gh issue create --title "✧ X" --label kind:theory --body-file b.md',
      'gh api -X POST repos/TAGC/oneiros/issues --input theory.json',
      'gh api repos/TAGC/oneiros/issues --jq ".[].number"',
      'gh api graphql -f query="{ repository(owner: \\"TAGC\\", name: \\"oneiros\\") { id } }"',
      'git commit -m "The hook blocks gh issue create --label kind:open and gh issue edit 142 --body"',
      'echo "gh api -X PATCH repos/TAGC/oneiros/issues/142 -f body=x"',
    ])
      expect(refuse(command)).toBeUndefined();
  });

  test('finds every write in a chained command', () => {
    expect(writes('gh issue edit 1 --body a; gh issue edit 2 -b b && echo ok')).toEqual([
      { issue: 1, what: 'body' },
      { issue: 2, what: 'body' },
    ]);
  });
});
