# Agentic workflow review — Logfire data (weekly)

Session 2026-09-19. Comparison periods: **last week** `2026-09-05T00:26:03Z` →
`2026-09-12T00:26:03Z`; **this week** `2026-09-12T00:26:03Z` → `2026-09-19T00:26:03Z`.
Service `pi`. Experiment verdicts use each change's exact ship/deploy cutoff, not only the
week buckets — raw week-to-week counts are workload/context, not rates or causal evidence.
This week carries much more telemetry volume; export gaps on 09-08→09-10 and 09-12→09-15
make raw weekly totals incomplete. Cost sums `pi.cost.usd` on `chat *` spans only; legacy
`pi.llm_request` spans double-count the same
model calls. Event names live in `span_name`; raw `attributes` are never selected. Mac and
omarchy stay separate where deploy timing differs.

## Weekly summary

### Fable session shape

| period / host | sessions | p50 peak | max peak | >200k | p50 cost | avg cost | total cost |
|---|---:|---:|---:|---:|---:|---:|---:|
| last week / mac | 17 | 110k | 330k | 2 | $4.76 | $12.19 | $207.28 |
| this week / mac | 9 | 112k | 322k | 3 | $5.39 | $13.19 | $118.69 |
| this week / omarchy | 44 | 70k | 200k | 0 | $2.09 | $5.66 | $237.80 |

No comparable last-week omarchy cohort exists in this window. Host mix means combined cost
movement is not causal on its own — see E1 for the fully-post-deploy cohort.

### Tool and telemetry shape

| metric | last week | this week |
|---|---:|---:|
| all tool calls | 1,174 | 4,220 |
| bash-nav calls | 195 | 655 |
| proper nav/edit calls | 396 | 1,081 |
| bash-nav share (of nav+edit) | 33.0% | 37.7% |
| repowise/cymbal calls | 7 | 6 |
| delegated calls | 12 | 26 |
| metric-reader noise | 0 | 63,312 |
| request-timeout noise | 0 | 164,268 |
| chat spans | 1,046 | 4,076 |

Noise appeared only after this week's instrumentation regression, so last week's zero is not
a healthy baseline — E6 uses its exact post-fix cutoff instead of the week bucket.

## Experiment-by-experiment review

### E1 — KUB-149 compaction reserve / OM ratio / context nudge

**Reminder.** Long sessions reached 250–330k context and became expensive. 14-day baseline:
29 fable sessions, p50 peak 114k, max 330k, 6 above 200k, $9.63/session.

**Change.** Reserve 64k, keepRecent 40k, OM ratio 0.18, nudge at 150k; deployed fully by
`2026-09-16T21:30Z`.

**Expected.** No post-deploy session above 200k; nudge once above 150k; compaction in
sessions crossing ~180k; lower session cost; handoff replaces runaway sessions.

**Observed.** Weekly mac numbers don't improve because the three this-week >200k mac
sessions include pre-deploy/transition activity. The exact fully-deployed cohort is stronger:
omarchy 20 sessions, p50 peak 62k, max 172k, 0 above 200k; mac only 1 session, peak 108k, 0
above 200k; post median cost $2.05 / average $6.65 (host-confounded); two fully-post omarchy
sessions crossed 150k (170k, 172k) and both emitted exactly one nudge; no fully-post session
crossed 180k, so the compaction mechanism itself was never exercised; one 322k mac session
started before deployment and is excluded.

**Verdict.** `inconclusive`, positive-signal. No session over 200k and clean single nudges in
the fully-post cohort support the change, but small mac sample and zero compaction triggers
mean it isn't proven yet.

**Caveats.** Mac sample = 1 session; compaction path unexercised; host mix confounds cost.

**Next gate.** More mac sessions, and at least one fully-post session that crosses ~180k to
actually trigger compaction.

### E2 — context-events instrumentation

**Reminder.** E1 couldn't be scored because compaction, OM, and nudge had no telemetry.

**Change.** Emit `pi.context.*` records keyed by `pi.session.id`.

**Expected.** Events appear for real sessions and join to chat spans; negligible overhead.

**Observed.** Last week: none (didn't exist). This week: compaction 1 event / 1 session;
compaction failures 2 / 2; nudges 5 / 4; OM observations recorded 170 / 32; reflections
recorded 98 / 22; dropped observations 7 / 3. High-context omarchy session IDs joined
correctly to chat spans.

**Verdict.** `confirmed`.

**Caveats.** Mac-side join not independently re-verified this week (relying on prior test
session).

**Next gate.** Verify mac event join on next mac pull; otherwise none — instrumentation is done.

### E3 — punk-steering v1 (prose/tool-gated steering)

**Reminder.** Main sessions used bash for navigation/editing despite dedicated tools existing.
Baseline by model/host was 45–75% bash-nav share.

**Change.** Replace static `APPEND_SYSTEM.md` guidance with tool-gated steering rules, still
advisory prose only.

**Expected.** Main-session bash-nav share below 20%; smart tools and delegation rise;
same-cwd `cd` no-ops disappear.

**Observed.** Broad weekly share got worse, 33.0% → 37.7%. The correct metric is
`bash-nav / (bash-nav + proper nav/edit)`, not bash-nav over all tool calls. Fully-post
weighted share barely moved: 51.8% → 49.7%. Every meaningful post cohort stayed well above
target: 40.1–61.3%. Same-cwd `cd` rose (164 calls / 23 sessions → 283 / 37). Smart-tool use
totaled 5 post-deploy calls; delegation totaled 7, concentrated in one cohort.

**Verdict.** `refuted` — advice alone did not move behavior.

**Caveats.** Ledger's "hard hook" fallback reference points at E4; it should point at E5
(readseek removal ≠ the hard-enforcement follow-on).

**Next gate.** None — superseded by E5. Fix the ledger's stale E4 cross-reference.

### E4 — uninstall pi-readseek; vanilla read/edit/write

**Reminder.** Readseek doubled read output, echoed writes, added schemas, and rejected 18% of
edits for stale anchors.

**Change.** Remove readseek override and use native read/edit/write.

**Expected.** Read average near 1,150 tokens, write near one line, edit errors no worse than
18%, smaller first-call context, no compensating rise in bash `sed -n`/`cat`.

**Observed.** Weekly aggregate is mixed (mixes pre/post removal): read average 5,005 → 2,726
tokens; write 9,583 → 4,405; edit error 3.2% → 0.9%. The exact post-removal cohort is
stronger: read 295 calls / 1,273 avg tokens / 1.7% errors; write 56 calls / 30 tokens / 0%
errors; edit 115 calls / 930 tokens / 1.7% errors. But bash substitutes persist post-removal:
`sed` 75, `cat` 38, `head` 5.

**Verdict.** `open`.

**Caveats.** This-week `readSeek_grep` counts still include pre-removal and host-lag sessions;
bash-substitute behavior not yet normalized against the target.

**Next gate.** Score `≥2026-09-23` once normalized comparison is available.

### E5 — punk-steering v2 guard rules

**Reminder.** E3 showed prose doesn't enforce tool choice.

**Change.** Guard rules with telemetry-only `observe`, then optional three-strike `advise`
enforcement (reject on strikes 1–2 with a `strike N of 3` warning + tool redirect; strike 3
rejects the call, strips normal tools, and forces `punk-handoff`).

**Expected.** Observe false-positive rate below 5% before flipping. After advise: bash-nav
below 10%, few third-strike blocks, more delegation, no `ctx_execute` abuse.

**Observed.** Last week: no guard telemetry (didn't exist). This week: 604 `guard-bash`
violations across 56 sessions; 21 read-outside-repo violations across 10 sessions; one
enforced event, which was the smoke test. Samples flag several cases needing classifier
review: mutating `cat >> ...`, `/tmp` artifacts, inline Python data processing, and
legitimate system-path reads.

**Verdict.** `open`; stays in `observe` mode — no flip to `advise` today.

**Caveats.** False-positive classes above are unlabeled; flipping now would strike on
legitimate commands.

**Next gate.** Label a bounded violation sample, fix obvious false positives, then score
`≥2026-09-24`.

### E6 — pi-otel noise reduction

**Reminder.** Debug bridge plus metrics exporter produced a feedback loop: roughly 14k junk
records/day on omarchy.

**Change.** `otel.logLevel: warn`, `signals.metrics: false`; keep traces/logs.

**Expected.** Metric-reader records reach zero for new processes; request-timeout noise
remains until the Bun/http fix; chat/tool spans stay intact.

**Observed.** Week totals mislead because the regression and the fix both landed this week:
63,312 metric-reader rows and 164,268 timeout rows over the full window. The exact post-fix
view: 1,220 metric-reader records from old omarchy processes, last seen
`2026-09-17T03:03:19Z`, then zero through window end. Timeout noise continued
post-fix — 26,732 rows (separate, known Bun/http issue). Real telemetry stayed intact: 2,134
chat spans / 114 chat sessions, 2,219 tool spans, 173 session-start rows.

**Verdict.** `confirmed`, with process-tail caveat.

**Caveats.** Old omarchy processes emitted metric-reader noise until they exited (last seen
`2026-09-17T03:03:19Z`) — expected tail, not a fix failure. Bun/http timeout noise is a
separate, still-open issue.

**Next gate.** None for this fix. Track Bun/http timeout separately.

### E7 — ctx_execute_file allow-list

**Reminder.** 37% of prior calls failed `File access blocked`, forcing bash fallbacks.

**Change.** Add a home-directory read allow-list so recon can inspect installed packages.

**Expected.** Error rate below 5%; installed-package recon succeeds; prerequisite for
read-outside-repo guard enforcement.

**Observed.** Weekly aggregate looks worse (13 calls / 7.7% errors last week vs. 45 / 28.9%
this week) but this week mixes pre-fix calls. The exact post-fix cohort: 18 calls, 1 error
(5.6%). The one error was `/usr/share/firefoxpwa/...`, outside the home allow-list.

**Verdict.** `open`.

**Caveats.** One error on 18 calls sits just above the 5% target; small sample.

**Next gate.** Score with E5 on `2026-09-24`; decide whether system paths belong in scope
before widening the allow-list.

### E8 — repowise augment telemetry and read success path

**Reminder.** Augment had no telemetry, the read success path never fired, and SessionStart
decisions couldn't be evaluated.

**Change.** Emit `pi.augment.fired`, run augment after successful reads, inject standing
decisions at SessionStart when relevant.

**Expected.** Computable hits, read p95 ≤1s, timeout rate ≤2%, bounded injected text.

**Observed.** Last week: no augment telemetry. This week/post-ship: SessionStart 49 firings /
38 sessions; read 99 calls / 33 sessions, p95 178ms, 0 timeouts; bash p95 135ms; find p95
643ms; no timeouts anywhere. For `read`, 1 hit found actionable context and surfaced a
model-facing notice; the other 98 logged lookup latency but injected nothing — all 99 still
paid the lookup cost. Session count already clears the stated ≥20 minimum.

**Verdict.** `open`, early pass.

**Caveats.** Hit rate is 1/99 for read; latency/plumbing evidence is solid but usefulness
evidence is thin.

**Next gate.** Formal score date is `2026-09-20`; keep `open` one more day unless annotation
requests early scoring.

### E9 — repowise full setup and standing decisions

**Reminder.** Mock embedder/no provider yielded zero decisions and freshness-only augment
output.

**Change.** Full provider/embedder setup, confirmed ADR/git/comment decisions, decision graph
links, real decision injection.

**Expected.** At least one SessionStart decision block, max ≤1,900 chars, a governed edit hit,
read p95 ≤1s; refute if zero blocks across ≥5 hypr-touching sessions.

**Observed.** Last week: no usable decision setup. This week/post-ship: SessionStart 49
firings / 38 sessions, 31 hits, 2 real decision blocks, max 1,660 chars, p95 137ms, 0
timeouts. Ten sessions touched `config/omarchy/hypr/*`; one received a decision block — clears
the ≥5-session refutation gate with room. Read path met the latency bar. Edit had 43 calls /
24 sessions with zero hits, but none of those edits touched a governed hypr path; the existing
hand test already verified the governed-edit notice fires correctly.

**Verdict.** `confirmed`, with hand-test caveat.

**Caveats.** Governed-edit hit count is 0 from natural traffic — confirmation for that path
rests on the earlier hand test, not on a natural edit hitting a governed decision. Watch for
the first natural governed edit and note whether it matches the hand-tested behavior.

**Next gate.** None to score; note first natural governed-edit hit when it occurs.

### E10 — pi-lsp edit-time diagnostics

**Reminder.** Py/TS errors were discovered after edits, causing re-edit/test loops.

**Change.** Vendored pi-lsp emits diagnostics in edit output without injecting empty user
turns.

**Expected.** LSP diagnostics on approximately 100% of py/ts edits, re-edit rate below 42%,
fewer test/type-check round trips, bounded output, no unavailable/initialize-failed warnings.

**Observed.** Last week: 18 py/ts file/session groups, 22% re-edit, 0% LSP. This week: 40
groups, 50% re-edit, 10% LSP. Exact post-ship cohort: 17 groups, 29% re-edit, 12% LSP, 12%
warnings, 1.35 edits/file. Re-edit signal is encouraging, but 12% coverage is far below the
~100% expectation and likely reflects host/deploy/config gaps rather than the mechanism
itself.

**Verdict.** `open`.

**Caveats.** Coverage shortfall (12% vs ~100% expected) not yet root-caused; may be
config/deploy, not the diagnostics logic.

**Next gate.** Verify mac installation and score `≥2026-09-24`; record the coverage warning
now.

### E11 — staged punk-sdlc planner role

**Reminder.** Main sessions absorb ticket, repo, Notion, and draft context during planning.

**Change.** Dispatch one planner per artifact stage (`intent.md`, `research.md`, `spec.md`,
`plan.md`) so main-session peak falls.

**Expected.** Main-session p50 peak per ticket down ≥30%; planner carries read volume; one
Plannotator round per stage.

**Observed.** Last week: no planner dispatch. This week: one planner dispatch, `AGIA-211
intent`, on `2026-09-17T12:12Z`. No completed ticket cohort or baseline exists, so cost/peak
comparison is impossible from this data alone.

**Verdict.** One dogfood dispatch; unscored.

**Caveats.** Single run, no baseline cohort — can't yet distinguish real dogfood use from a
smoke test at the telemetry level.

**Next gate.** Build a baseline and run against a real ticket before scoring.

## Status table

| experiment | status this week | next gate |
|---|---|---|
| E1 | inconclusive, positive signal | more mac + one fully-post >180k session |
| E2 | confirmed | verify mac event join |
| E3 | refuted | superseded by E5; fix stale E4 ledger reference |
| E4 | open | score ≥09-23 |
| E5 | open; stays in observe | label/fix false positives; score ≥09-24 |
| E6 | confirmed | separate Bun/http timeout issue tracked apart |
| E7 | open | larger post sample; score with E5 ≥09-24 |
| E8 | open, early pass | formal score ≥09-20 |
| E9 | confirmed, hand-test caveat | note first natural governed-edit hit |
| E10 | open, early coverage warning | verify mac; score ≥09-24 |
| E11 | one dogfood dispatch; unscored | baseline + real ticket cohort |

## Caveats (cross-cutting)

- Week-bucket comparisons are workload/context, not causal rates, wherever a change shipped
  mid-week (E1, E3, E4, E6, E7) — exact post-cutoff cohorts are the load-bearing numbers.
  Host mix (mac vs omarchy) further confounds any combined weekly total.
  Small post-deploy samples (E1 mac = 1 session, E4/E7 post cohorts) mean single outliers can
  swing a metric.
- E9's `confirmed` verdict leans on one hand-tested governed-edit hit rather than a natural
  one; flag if a natural hit later contradicts it.
- E11 has no baseline cohort yet, so "one dogfood dispatch" is a status label, not a scored
  result.

## Next gates (roll-up)

- `2026-09-20`: E8 formal score.
- `2026-09-23`: E4 score.
- `2026-09-24`: E5, E7, E10 score.
- Ongoing: E1 mac sample + fully-post >180k session; E2 mac event-join verification; E9
  natural governed-edit hit; E11 baseline + real ticket cohort.
