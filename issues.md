# Issues and possible improvements

Found while porting workday-cli onto the template and replaying its requests
(`~/dev/braintrust/tools/workday-web/docs/replay.md`). To triage; an item says when it was fixed.

## Setup

- **`context:login` waits silently when `.env.<context>` has the wrong keys.** workday-cli's file
  says `WORKDAY_USERNAME` and `WORKDAY_PASSWORD`; the template reads `USERNAME` and `PASSWORD`. It
  found the file, read no credentials, and opened a browser to wait for a person, with no word
  about the file. It could say "found .env.sandbox, but no USERNAME and PASSWORD in it".
  **Fixed: login names the keys the file has.**
- **`configure --into` copies untracked files.** A draft doc not yet committed in the template
  (`docs/tuning.md`) landed in the new CLI's first commit. It could copy what git tracks only.
  **Fixed: copies what git tracks, when the template is a checkout.**
- **`site/domain.ts` drops the helpers' options.** The template calls `siteHelpers(page)`, so
  `dryRun` and `contextUrl` never reach the helpers, and a site that writes can't stop at the save
  under `--dry-run` without changing the signature first. Passing `(page, options)` through costs
  nothing for a read-only site.
  **Fixed: `siteHelpers(page, options)`.**
- **A site's own helper library has to be merged by hand.** Workday's moves (tasks, prompts,
  submit) sat beside the generic ones; the port added `appHelpers` combining both and changed
  `op.ts`'s type. A documented place for a site's own helpers would make this a copy, not an edit.
- **`tests/site.test.ts` fails once `site.ts` is filled for a site unlike the defaults.** Two tests
  check the generic sign-in paths and start page, which Workday replaces on purpose, and a build's
  `ci:check` would then fail. new-site.md could say that these two tests are the template's and
  are rewritten with the site's own sign-in path and start page.

## Measuring builds
  **Fixed: new-site.md says to rewrite the two tests.**

- **A build's quality is hard to read off afterwards.** To grade a replayed build the driver reads
  the request's state, op and summary; whether the op returns what was asked needs a run of it.
  A build could record its final verify call's output in the request (`result.example`), so a
  grader can judge it without signing in again.
- **A done request's `reason` repeats the whole summary.** R-0001 ended `done` with `reason` and
  `result.summary` both holding the planner's full intent (a paragraph), and the worker printed
  it on the last line. `reason` is for why a request ended other than done; the closing line
  could name the op, the commit and the revisions, and leave the intent to `request:status`.

## Found in the replay's later requests
  **Fixed: the reason is `built {op} (n revision(s)), {commit}`; `result.summary` keeps the intent.**

- **An explore agent stopped at a permission prompt.** The replay's R-0010 (`application:list`) ended
  `blocked` after 7 minutes: "the builder agent (explore) stopped at a prompt only a person can
  answer; allow it in the agent's settings". It was Claude Code's own check on a zsh one-liner
  it couldn't parse (`${=a}`), which permission settings don't skip; awf blocked before the
  prompt's self-denial. awf's side is in awf's workday-replay-findings. Here: authoring.md could
  tell agents to put long shell loops in a script file under the scratchpad, not one line.
  **Fixed here: agents are told to put long shell commands in a script file. awf's side is open.**
- **A request queued behind a blocked one waits with no word of it in the worker's exit.** R-0013
  (a change to `application:move`) stayed `received` because R-0012 holds that op and is blocked on
  a question; the worker exited, and only `request:status` says "waiting for R-0012". The worker's
  closing line could list what is left waiting and on what.
  **Fixed: the worker's exit lists what it leaves waiting, and on what.**
