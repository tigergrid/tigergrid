# Features: what TigerGrid does, and what Base still needs

TigerGrid's free tier, **Base**, is the open-source CLI and TUI on one machine: agent transcripts and local git, no account, and nothing leaves the machine. This page lists what is built, as of v1.3.0, and what the plan still holds for Base, which is due to ship by **31 December 2026**.

The plan is the two GitHub milestones, [First public release](https://github.com/tigergrid/tigergrid/milestone/1) and [Links and review](https://github.com/tigergrid/tigergrid/milestone/2), plus the Base issues without a milestone. How each feature works is in the [README](../README.md) and the pages it links to: [REPORT.md](REPORT.md), [SUGGEST.md](SUGGEST.md) and [TUI.md](TUI.md).

**Status:** ✅ done · 🟡 partly done · ⬜ not started

## 1. Built

### Sources and counting

| Feature | What it does |
| --- | --- |
| Claude Code transcripts | Sessions, prompts (human turns only: no tool results, slash-command echoes, meta or sidechain messages) and tokens per model and day. Usage deduplicated by message id. Several projects folders (`--claude-dir`, repeatable); a copy in two of them counts once |
| Codex rollouts | `sessions` and `archived_sessions`, compressed `.jsonl.zst` rollouts included. Prompts are `task_started` turns outside sub-agent threads; sub-agents add tokens only. Sessions Codex imported from Claude Code are skipped, as copies |
| Git history | Repos up to `repoScanDepth` (4) levels under each git root, repos nested in repos, and checked-out submodules at any depth. Filtered by `--author` (default `git config user.email`), deduplicated by hash across clones and worktrees |
| AI-assisted commits | An agent `Co-Authored-By` trailer or a `Generated with …` footer |
| Fresh tokens | Uncached input + cache writes + output; cache reads excluded |
| Session titles | Claude Code's `ai-title` (a `custom-title` rename beats it) and Codex's thread names |
| Files a session wrote | Claude Code's `Edit`, `MultiEdit`, `Write` and `NotebookEdit` calls; Codex's `apply_patch`, also when quoted inside code it ran |
| Prompt words | Counted per session for `--suggest`; prompt text is never kept |

### The graph

| Feature | What it does |
| --- | --- |
| Contribution graph | GitHub-style, weeks from Sunday, in the terminal. Five metrics: `prompts`, `sessions`, `tokens`, `commits`, `ai` (`-m`); tool filter `claude`, `codex` or `all` (`-t`) |
| Window | 52 weeks by default (`-w`). A window wider than the terminal shows its most recent weeks and says so; piped output isn't cut |
| Combined graph | A comma list of metrics (`-m prompts,sessions,ai`) draws one bar per metric per day, in the terminal, SVG and TUI |
| Levels | GitHub-style quartiles over all your history, so a day keeps its colour whatever the window |
| Stats | Headline totals, current and longest streak, busiest day, window totals |
| Look | `matrix` or `wide` cells (`--cells`); light or dark theme, asked from the terminal (`--theme`); a colour per metric |

### Exports

| Feature | What it does |
| --- | --- |
| SVG card | `--svg`: follows `prefers-color-scheme`, with day tooltips. `bun run svg`, `svg:all` (one per metric) and `svg:combined` |
| JSON | `--json`: per day, sessions, prompts, tokens, commits and projects |
| CSV | `--csv`: one row per day, quiet days as zeros, per-tool columns |
| Markdown report | `--md`: what was scanned, summary, month by month, the 12 busiest projects with repos, models, issues, sessions and commits, tokens per model, and every rule with the parameter values used. [REPORT.md](REPORT.md) |
| Suggested projects | `--suggest`: a draft of clients and projects with the evidence for each, as JSON and Markdown, sorted by `--sort`. [SUGGEST.md](SUGGEST.md) |

### Linking (Markdown report)

| Feature | What it does |
| --- | --- |
| Session → project | The folder a session ran in, up to the innermost repo; a folder holding repos is one project. These folder projects are separate from the `projects` in your settings file. Folders since moved or deleted show as "no longer on disk" |
| Commit → session | Author time while the session was active (`gapMinutes`, 30), or up to `graceMinutes` (30) after, in the commit's repo or a folder above it; the deepest folder wins |
| Issue references | `#12`, `GH-12`, `owner/repo#12` and issue URLs in commit messages |
| Lines added and removed | One `git log --shortstat` pass over the window's repos, for the report only |

### Suggested projects

| Feature | What it does |
| --- | --- |
| Evidence onto repos | A session counts for the repos it wrote in, by share of its writes, else for its folder; commits for their repo |
| Grouping and naming | Folder-name stems group repos (generic names like `api` only with siblings); names take the spelling titles and prompts use, CamelCase first |
| Containers | `org`, `docs`, `notes` and the like are split by the project folders on each written path (`02.TigerFlows` → Flows); unclaimed folders are listed |
| Joins | Same name; a folder and the repos it holds when the names nest; a project whose sessions name a busier one (`suggestJoinPercent`, 33) |
| Clients | The first folder below the git root, archive folders aside |
| Your projects | `projects` in the settings file: a name, and optionally a client, aliases and paths. Kept as written, given what matches them, never minor. An alias takes over a renamed project's history |

### Interactive TUI

`tigergrid -i`: the graph, stats and exports full screen. Hotkeys switch metric, tool, cells, theme and git, widen or narrow the window, and move it back through history as far as the first recorded day. `/` commands mirror the flags: `/metric`, `/tool`, `/weeks`, `/cells`, `/theme`, `/git`, `/svg`, `/json`, `/csv`, `/md`. Rescan with `r`. [TUI.md](TUI.md)

### Settings

| Feature | What it does |
| --- | --- |
| Settings file | `~/.config/tigergrid/config.json` (or `$XDG_CONFIG_HOME`, or `--config`): `gitRoots`, `authors`, `claudeDir`, `codexDir`, `rules`, `projects`. A flag beats the file, the file beats the default |
| Rule parameters | `rules.params` overrides `gapMinutes`, `graceMinutes`, `repoScanDepth`, `shortIdLength` and the three `--suggest` thresholds |
| Strict checks | Broken JSON, an unknown key or a wrong value stops the run with the file and key named; nothing is silently ignored |

### Rules, contracts and reference

| Feature | What it does |
| --- | --- |
| Rules registry | Every rule, parameter and word list in one place (`src/rules/`); the report renders its rules from it, and tests check every rule is implemented and every parameter used |
| Source contracts | What the parsers read from Claude Code, Codex and git, with redacted real-shape fixtures per version (`src/contracts/`). `bun run contracts` checks this machine's transcripts against them |
| Codex check | `bun run codex-check` prints, per Codex rollout, whether the loader skips it as an import, whether it is a sub-agent thread, its first timestamp and its record counts |
| `reference.json` | The registry and contracts as JSON, attached to every release for the docs site |

### Distribution and trust

| Feature | What it does |
| --- | --- |
| Standalone binaries | linux-x64, linux-arm64 and darwin-arm64, built and smoke-tested per target, released with `SHA256SUMS` on a version tag; `curl` install. `--version` prints the commit it was built from |
| npm package | The parsers (`loadSources`), for Node.js 22.17 or newer |
| No network | `test/network.test.ts` runs every CLI mode under strace and fails on any connection |
| Tests and CI | `bun test` on fixtures with documented expected numbers, a pty test of the TUI, smoke tests of every binary; format, typecheck and lint on every commit |

## 2. Still planned for Base

| Feature | Status | What is left | Issue |
| --- | --- | --- | --- |
| Event schema v1 | ⬜ | Events as the record, with source ids, raw token categories, an envelope with schema and parser versions, and `docs/events.md`. Today the record is per-day counts | [#1](https://github.com/tigergrid/tigergrid/issues/1) |
| Parsers emit events | ⬜ | Claude Code and Codex parsers yield events; days, JSON and graph are computed from them, with identical output | [#2](https://github.com/tigergrid/tigergrid/issues/2) |
| Git commit events | ⬜ | One event per commit with repository identity, and which marker made it AI-assisted instead of a flag | [#3](https://github.com/tigergrid/tigergrid/issues/3) |
| Event identity and deduplication | ⬜ | Ids from source ids, a local device id, imported copies mapped to the original; two overlapping exports merge to each event once | [#4](https://github.com/tigergrid/tigergrid/issues/4) |
| CSV export | ✅ | Built (`--csv`, `bun run csv`, `/csv`). Coverage columns come with #7 | [#6](https://github.com/tigergrid/tigergrid/issues/6) |
| Source coverage | ⬜ | Per source: files, first and last record, days covered; "no data" drawn apart from "no activity"; a hint at `cleanupPeriodDays`; coverage in JSON and CSV | [#7](https://github.com/tigergrid/tigergrid/issues/7) |
| README, recorded demos, counting rules | 🟡 | README and counting rules are written. Left: VHS recordings from fixture data, a GIF at the top, the public decisions in `docs/`, a profile-README recipe | [#9](https://github.com/tigergrid/tigergrid/issues/9) |
| Canonical repository identity | ⬜ | Normalized remote URL, else the root commit; two checkouts or worktrees of one repo are one repo | [#12](https://github.com/tigergrid/tigergrid/issues/12) |
| Issue keys | 🟡 | GitHub-style references in commit messages are read for the report. Left: keys in branch names (`feat/ABC-123-…`) and tracker keys (`LIN-88`), sessions keyed through their branch and commits, a summary per key, keys in JSON and CSV | [#13](https://github.com/tigergrid/tigergrid/issues/13) |
| Evidence for suggested links | ⬜ | Co-author trailer, branch, files on both sides and time overlap per link, in the review screen and JSON; unreviewed until decided | [#14](https://github.com/tigergrid/tigergrid/issues/14) |
| Session → repository, branch and commit links | 🟡 | Sessions link to folder projects, and commits to sessions by time, in the report. Left: repository by canonical identity, branch from the transcript, commit by co-author trailer, branch and edited files, each with its evidence | [#17](https://github.com/tigergrid/tigergrid/issues/17) |
| Active time | 🟡 | A session's active spans (split at `gapMinutes`) exist for commit linking. Left: the union across parallel sessions as active time, per day, repo and issue key, in the terminal, JSON and CSV | [#18](https://github.com/tigergrid/tigergrid/issues/18) |
| Local history files | ⬜ | Append-only JSONL by month, schema version with migration, atomic writes and a lock; review decisions stored here | [#19](https://github.com/tigergrid/tigergrid/issues/19) |
| TUI review screen | ⬜ | Accept, reject or reassign suggested links with the keyboard, open diffs with `git show`; decisions stored locally | [#20](https://github.com/tigergrid/tigergrid/issues/20) |
| Demo dataset and `--help --json` | ⬜ | A built-in fictional dataset for new users, docs and recordings; the flag list as JSON for the CLI reference | [#21](https://github.com/tigergrid/tigergrid/issues/21) |
| Docs site, `docs.tigergrid.dev` | 🟡 | Reference pages for the rules and source contracts render each release's `reference.json`. Left: guides for every feature, full-text search, CLI examples run against the demo dataset (#21) at build time (perhaps interactive), and a rebuild on every release | [#32](https://github.com/tigergrid/tigergrid/issues/32) |
| Homebrew and Windows | ⬜ | A Homebrew tap updated on release; a Windows binary once tested in CI; release notes naming the commit | [#22](https://github.com/tigergrid/tigergrid/issues/22) |
| Release workflow and install | ✅ | Shipped in v1.1.0 | [#5](https://github.com/tigergrid/tigergrid/issues/5) |
| Interactive TUI | ✅ | Shipped; the review screen is #20 | [#8](https://github.com/tigergrid/tigergrid/issues/8) |
| Network test | ✅ | Shipped | [#15](https://github.com/tigergrid/tigergrid/issues/15) |

The milestone [First public release](https://github.com/tigergrid/tigergrid/milestone/1) closes when every gate is met: the event export is the record and the daily views are computed from it; CI is green; a tagged release ships tested binaries and checksums; CSV export and source coverage are visible; the TUI works on real data; and the README alone gets someone from download to graph in under a minute.

## 3. Planned after Base

| Feature | What it is | Issue |
| --- | --- | --- |
| Launch | Show HN, curated lists, community posts and a technical write-up, once the first public release is out | [#11](https://github.com/tigergrid/tigergrid/issues/11) |
| More agent sources | Cursor, Gemini CLI, GitHub Copilot CLI, Aider, OpenCode; one issue per source when scheduled | [#10](https://github.com/tigergrid/tigergrid/issues/10) |
| Optional sync client | `tigergrid login`, sync of derived events only, with a dry run of the exact payload; nothing until you sign in | [#16](https://github.com/tigergrid/tigergrid/issues/16) |
| Threads and sessions | A transcript is a thread; a session is one sitting of it, cut at `gapMinutes` and midnight | – |
| Gap calibration | A diagnostic of inter-prompt gaps, to set `gapMinutes` from measurement | – |
| Work blocks | Overlapping sessions of one person merged, so parallel agents are never summed | – |
| Clients and task categories | `clients` and `taskCategories` in the settings file, next to `projects` | – |
| Labeller | Each session labelled with a project, client and task categories, from paths first, then words, with its evidence; unlabelled below a threshold | – |
| Your projects in the report | A section per project from the settings file and per client, next to the folder projects, with category shares | – |
| Labelling evaluation | Precision and recall on hand-labelled sessions, to choose the thresholds | – |
