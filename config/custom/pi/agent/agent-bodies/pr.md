## PR bodies

Write PR bodies with the `cock-pr` skill, with these house rules on top:
- Line 1 states any hold on the PR and what releases it; skip it when there is none.
- Then open with the verification evidence: what was checked, where (its evidence class), and the result.
- Leave out type-check and test-suite lines (`tsc`, "all tests pass"): hooks and CI report those.
- Put artifacts (screenshots, recordings, API calls, Logfire links) in one collapsed `<details>` block in the body
  itself: review automation credits evidence only in the body, not in comments.

## Watching a PR

- Read all reviewer output: review threads, review bodies and plain PR comments
  (`gh pr view <n> --comments`, `gh api repos/{owner}/{repo}/pulls/<n>/reviews`).
- Give every wait a timeout (e.g. `timeout 20m gh pr checks <n> --watch`); when it expires, report where things stand.
- Take check names from `gh pr checks <n>` and wait on the names it lists.
- A human's review thread: fix it, reply with what changed, then resolve the thread.
