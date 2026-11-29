import { describe, expect, test } from 'bun:test';
import { bodyWrites, refusal } from './question-body';

const questions = new Set([142]);
const question = (n: number) => questions.has(n);

describe('the question body guard', () => {
  test('refuses a new question issue made with gh', () => {
    for (const command of [
      'gh issue create --title "Q?" --label kind:open --body-file q.md',
      'gh issue create -t "Q?" -l kind:conflict,area:memory -b "text"',
      'gh api -X POST repos/TAGC/oneiros/issues --input q.json -f "labels[]=kind:open"',
    ])
      expect(refusal(command, question)).toContain('a new question issue');
  });

  test('refuses a question body edited with gh, however it is sent', () => {
    for (const command of [
      'gh issue edit 142 --body-file b.md',
      'gh issue edit 142 -F b.md',
      'cd x && gh issue edit #142 --body "new"',
      'gh api -X PATCH repos/TAGC/oneiros/issues/142 -f body=@b.md',
      'gh api repos/TAGC/oneiros/issues/142 --method PATCH --input body.json',
      'timeout 60 gh issue edit 142 -b new',
      'echo ok; GH_REPO=TAGC/oneiros gh issue edit 142 --body new',
      'x=$(gh issue edit 142 --body new)',
    ])
      expect(refusal(command, question)).toContain('question #142');
  });

  test('allows the publisher, reads, comments, labels and other issues', () => {
    for (const command of [
      'bun run question:publish plan.yaml --issue 142 --live',
      'bun run question:read 142',
      'gh issue view 142 --comments',
      'gh api repos/TAGC/oneiros/issues/142 --jq .body',
      'gh issue comment 142 --body-file answer.md',
      'gh api repos/TAGC/oneiros/issues/142/comments -f body=hi',
      'gh issue edit 189 --body-file b.md',
      'gh issue edit 142 --add-label area:memory',
      'gh issue edit 142 --title "A better title?"',
      'gh issue close 142 --reason "not planned"',
      'gh issue create --title "✧ X" --label kind:theory --body-file b.md',
      'gh api repos/TAGC/oneiros/issues --jq ".[].number"',
      'git commit -m "The hook blocks gh issue create --label kind:open and gh issue edit 142 --body"',
      'echo "gh api -X PATCH repos/TAGC/oneiros/issues/142 -f body=x"',
    ])
      expect(refusal(command, question)).toBeUndefined();
  });

  test('finds every write in a chained command', () => {
    expect(bodyWrites('gh issue edit 1 --body a; gh issue edit 2 -b b && echo ok')).toEqual([1, 2]);
  });
});
