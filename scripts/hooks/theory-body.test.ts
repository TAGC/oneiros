import { describe, expect, test } from 'bun:test';
import { bodyWrites, refusal } from './theory-body';

const theories = new Set([189]);
const theory = (n: number) => theories.has(n);

describe('the theory body guard', () => {
  test('refuses a new theory issue made with gh', () => {
    expect(
      refusal('gh issue create --title "✧ X" --label kind:theory --body-file b.md', theory),
    ).toContain('a new theory issue');
  });

  test('refuses a theory body edited with gh, however it is sent', () => {
    for (const command of [
      'gh issue edit 189 --body-file b.md',
      'gh issue edit 189 -F b.md',
      'cd x && gh issue edit #189 --body "new"',
      'gh api -X PATCH repos/TAGC/oneiros/issues/189 -f body=@b.md',
      'gh api repos/TAGC/oneiros/issues/189 --method PATCH --input body.json',
      'timeout 60 gh issue edit 189 -b new',
      'echo ok; GH_REPO=TAGC/oneiros gh issue edit 189 --body new',
      'x=$(gh issue edit 189 --body new)',
    ])
      expect(refusal(command, theory)).toContain('theory #189');
  });

  test('allows the publisher, reads, comments and other issues', () => {
    for (const command of [
      'bun run theory:publish plan.yaml --issue 189 --live',
      'gh issue view 189 --comments',
      'gh api repos/TAGC/oneiros/issues/189 --jq .body',
      'gh issue comment 189 --body "Viva, 29 Nov 2026"',
      'gh api repos/TAGC/oneiros/issues/189/comments -f body=hi',
      'gh issue edit 53 --body-file b.md',
      'gh issue edit 189 --add-label promising',
      'gh issue create --title "Q" --label kind:open --body-file q.md',
      'git commit -m "The hook blocks gh issue create with kind:theory, and gh issue edit 189 --body"',
      'echo "gh api -X PATCH repos/TAGC/oneiros/issues/189 -f body=x"',
    ])
      expect(refusal(command, theory)).toBeUndefined();
  });

  test('finds every write in a chained command', () => {
    expect(bodyWrites('gh issue edit 1 --body a; gh issue edit 2 -b b && echo ok')).toEqual([1, 2]);
  });
});
