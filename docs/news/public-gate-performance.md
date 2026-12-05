# News public gate performance

## Cause and scope

The gate builds the complete site once in review mode and once in production
mode. Each build regenerates three OG cards for every public edition. With the
current catalog (100 editions, 98 public), that means 294 rasterizations per
build, or 588 for `check:news-public`.

Satori already converts text into SVG paths using the bundled Noto Sans JP
fonts. Resvg nevertheless defaults to loading system fonts for every new
renderer. On the Hermes Mac mini, even rasterizing a small path-only SVG took
1,246.5 ms with system fonts enabled, versus 0.22 ms with them disabled. The
baseline full build spent 395.03 seconds in system CPU time; Astro itself
reported only 6.25 seconds for its build.

The generator now explicitly embeds font outlines and disables Resvg system
font loading. It still regenerates every card on every build: no cache keys,
stale artifacts, or cache warm-up are required for this optimization. The
whole-site build, both publication modes, and all existing artifact checks
remain in place. Hermes timeouts and gate configuration are unchanged.

## Reproduction

Run each measurement serially on the same host and catalog, with the project's
Node toolchain on `PATH`. Keep full output in local log files:

```sh
/usr/bin/time -p npm run build > /tmp/news-build.log 2>&1
tail -n 40 /tmp/news-build.log
/usr/bin/time -p npm run check:news-public > /tmp/news-check.log 2>&1
tail -n 40 /tmp/news-check.log
/usr/bin/time -p npm run test:news > /tmp/news-tests.log 2>&1
tail -n 40 /tmp/news-tests.log
```

Do not change the production checkout, scheduler, inbox, or timeouts to run
these measurements. An isolated checkout on the same host is sufficient.

## Verification

The OG regression test renders the same Japanese/Latin content and QR image at
all three supported sizes with and without host font loading. It requires
path-based text and byte-identical PNG output.

Measured on 2026-12-05 on the Hermes host (Mac mini, arm64, Node 22.23.5), in an
isolated worktree based on `12aae66`. The production checkout, jobs and inbox
were only inspected, not changed; the actual cron job was not invoked.

| Command | Before (seconds) | After (seconds) | Hermes limit (seconds) |
| --- | ---: | ---: | ---: |
| `npm run build` | 550.39 | 27.62 | 180 |
| `npm run check:news-public` | 1083.35 | 55.64 | 300 |

The final after measurements include all existing public assets, including
the tracked carousel images. Each build regenerated all 294 cards, and the
combined check regenerated 588. This reduces elapsed time by about 95% without
skipping any build stage or verifier assertion.

- All 294 PNGs and `share-copy-index.json` are byte-identical to the baseline.
- Review verification: 108 routes; production: 105 routes and 3 hidden routes.
- Production feed: 98 items; five self-hosted News font assets.
- `npm run test:news`: 12 files, 215 tests passed (7.24 seconds wall time),
  including the three new real-renderer comparisons.
- `npm run verify:news-build:production` alone: 0.65 seconds, confirming that
  catalog validation and artifact scanning are not the bottleneck.
- Syntax and whitespace checks passed. No standalone lint command is configured.

These are local measurements of the checked-in catalog, not a guarantee about
future catalog sizes or a replay of a production candidate. A merge and the
next gate's checkout of the updated main branch are required for Hermes to
benefit; no timeout or scheduler adjustment is needed.
