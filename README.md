# TigerGrid

[![CI](https://github.com/tigergrid/tigergrid/actions/workflows/ci.yml/badge.svg)](https://github.com/tigergrid/tigergrid/actions/workflows/ci.yml)

A GitHub-style contribution graph of your AI coding agents: Claude Code and Codex sessions, prompts and tokens, plus the share of your git commits that agents co-authored. Everything is read locally; nothing leaves the machine (`test/network.test.ts` runs every CLI mode under strace and fails on any network connection).

```sh
bun install
bun start                    # prompts, last 52 weeks
bun start -m sessions        # pick the metric: prompts | sessions | tokens | commits | ai
bun start -m tokens -t codex # ...and the tool: claude | codex | all
bun start -m prompts,sessions,ai  # several metrics in one graph
```

Run `bun start --help` for all flags.

### The window

The window is the last 52 weeks unless `-w <n>` says otherwise. A week takes two columns in the `matrix` cell style and three in `wide`, so a 210-column terminal fits about 100 weeks in `matrix` or 68 in `wide`. A window wider than the terminal shows its most recent weeks with a note saying so, and the stats under it still cover the whole window. In the TUI you can also move the window back through your history (see [Interactive](#interactive)). Piped output isn't cut, so `bun start -w 156 | less -S` scrolls sideways, without colour.

### Combined graphs

`-m` takes a comma list of metrics, agent and git ones mixed, and draws them as one graph. It works the same everywhere `-m` does: the terminal graph, `--svg`, `bun run svg`, `bun run svg:all` and the TUI's `/metric`.

```sh
bun start -m sessions,commits,ai --svg out/combined.svg
bun run svg:combined               # the same for 53 weeks, into out/tigergrid-combined.svg
bun run svg:combined -m prompts,ai # another list, same file
```

Each day becomes a run of bars, one per metric in the order given. A bar's colour is the metric's and its height is the metric's level, 0 to 4; level 0 is a thin grey baseline. Levels are quartiles per metric, so a bar compares that day with the metric's other days, not with the other metrics: a full commit bar next to a half prompt bar is a busy commit day and an ordinary prompt day.

In the terminal, a legend under the graph names the bars and the summary shows active days and streaks per metric. The SVG card has the title, each metric's total in one line, the bars and the legend; hovering a day shows one tooltip with every metric's count. `-t` filters only the agent metrics (prompts, sessions, tokens), since commits come from git, and the title names both: `Agent activity · Codex + git`. A list of git metrics alone is titled `Git activity`. `--cells` shapes single-metric graphs and has no effect here.

### Interactive

```sh
bun start -i                 # or: bun run tui, tigergrid -i
bun start -i -m tokens -t codex   # the other flags set where it starts
```

`-i` opens a fullscreen TUI with the same graph, stats and exports. Keys switch what's shown: `← →` metric, `t` tool, `c` cells, `l` light/dark, `+ -` four weeks more or fewer, `[ ]` move the window four weeks back or forward, `g` git on/off, `s` / `j` write `out/tigergrid.svg` / `.json`, `r` rescan, `?` help, `q` quit. Type `/` for commands that mirror the flags: `/metric prompts,sessions,ai`, `/tool codex`, `/weeks 26` (or `fit`), `/cells wide`, `/theme light`, `/git off`, `/svg [file]`, `/json [file]`, `/csv [file]`, `/md [file]`. The window starts at 52 weeks ending today (or `-w`), and `+ -` widen or narrow it from there. `[` moves it back through your history, as far as the week of your first recorded day, and `]` forward again, never past today; the headline then reads `in the 52 weeks to <date>`. A line above the graph names the window's first and last day. The stats and the `/svg`, `/json`, `/csv` and `/md` exports always cover the window on screen. When the window is wider than the terminal, the graph shows its most recent weeks and says so. How it's built and tested: [docs/TUI.md](docs/TUI.md).

### Exports

| Script            | Output                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `bun run svg`     | `out/tigergrid.svg`, 53 weeks of prompts. Extra flags pass through: `bun run svg -m tokens -t claude`       |
| `bun run svg:all` | `out/tigergrid-<metric>.svg` for all five metrics. Extra flags pass through: `bun run svg:all --cells wide`. `-m prompts,sessions,ai` writes just those, plus their combined graph `tigergrid-prompts-sessions-ai.svg` |
| `bun run svg:combined` | `out/tigergrid-combined.svg`, 53 weeks of agent sessions, commits and AI-assisted commits as one [combined graph](#combined-graphs). Extra flags pass through; a `-m` list replaces the three: `bun run svg:combined -m prompts,ai` |
| `bun run json`    | `out/tigergrid.json`, per-day sessions/prompts/tokens/commits/projects. Flags pass through too.             |
| `bun run csv`     | `out/tigergrid.csv`, the same window as a table for spreadsheets: [one row per day](#csv). Flags pass through too. |
| `bun run suggest` | `out/suggest.json`: a [draft of your clients and projects](#suggested-projects) with the evidence for each, from the last 52 weeks, and `out/suggest.md`, a report of it. Flags pass through too: `bun run suggest -w 520` covers ten years, so long-lived repos show their older commits too. |
| `bun run md`      | `out/tigergrid.md` and `out/tigergrid.svg`: a [Markdown report](#markdown-report) of the last 52 weeks, with projects, repos, sessions and commits. Flags pass through too. |

#### CSV

`--csv` prints one row for every day from the start of the window to today, quiet days included as zeros, so the dates run without gaps when you chart them. The columns:

```
date,claude_sessions,codex_sessions,claude_prompts,codex_prompts,claude_tokens,codex_tokens,commits,ai_commits
```

`date` is the local calendar day (`YYYY-MM-DD`); every other value is a whole number, counted as in `--json`, with tokens meaning fresh tokens. There are no total columns, since `claude_prompts + codex_prompts` is one formula, and no projects, which don't fit one cell; `--json` has them. `--json` and `--csv` both print to stdout, so a run takes one or the other.

#### Markdown report

`--md <file>` writes a report of the window as plain GitHub-flavoured Markdown (headings, tables, emphasis), and the graph as an SVG with the same name next to it, which the report shows. Any Markdown tool turns it into HTML or PDF; `pandoc out/tigergrid.md -o report.html`, for one. The graph and stats still print as usual. The report has:

1. **What was scanned**: the window, the transcripts, repos, roots and authors.
2. **Summary**: sessions, prompts and fresh tokens per tool; commits, AI co-authored, made during a session, lines added and removed, issues referenced; active days, streaks and the busiest day.
3. **Month by month**: the CSV's numbers by month, with a bar per week of each month's prompts. Months before the first record are left out.
4. **Projects**: an overview line each, then a section for each of the 12 busiest: its repos and folders, the models it used, the issues its commits name, its 10 busiest sessions and the commits made during them.
5. **Models**: tokens per model over the window.
6. **How this report links things**: every rule and the parameter values the report was made with, so a reader can check every number. The wording comes from one place, [`src/rules/registry.ts`](src/rules/registry.ts); the numbers from [`src/rules/params.ts`](src/rules/params.ts) or the config file's `rules.params`.

The report links what the other exports only count:

- **Session → project.** A session belongs to the folder it ran in, taken up to the innermost repo that holds it. A folder that isn't in a repo but holds repos, and that a session ran in (`~/develop/acme` with `api` and `web` in it), becomes one project with those repos in it. So does a repo with repos nested inside it. The home directory and the `--git-root` directories never group repos this way. The report doesn't use the [`projects`](#config-file) in your settings file yet.
- **Commit → session.** A commit belongs to a session when its author time falls while the session was active, or up to 30 minutes after (`graceMinutes`), and the session ran in the commit's repo or in a folder above it. A session counts as active from one record to the next unless 30 minutes pass without one (`gapMinutes`), so a session resumed a week later doesn't claim the commits in between. When several sessions fit, the one in the deepest folder wins.
- **Gone folders.** Transcripts keep the folder a session ran in, even after it's moved or deleted. Those show as "no longer on disk", with their sessions, branches and models, but no commits, since there's no repo left to read.
- **Issues** are GitHub-style references in commit messages: `#12`, `GH-12`, `owner/repo#12` or an issue URL.

The report counts and links what's on this machine; it doesn't estimate time or effort. Line counts need one more `git log --shortstat` pass over the window's repos, which the other outputs skip because it makes git about ten times slower (around a second on a machine with 77 repos). The report names folders, branches and commit subjects, so read it before you share it. How the report is assembled, with diagrams: [docs/REPORT.md](docs/REPORT.md).

#### Suggested projects

`--suggest <file>` writes a first draft of your clients and projects as JSON, guessed from the window's evidence, so you don't start a projects list from a blank page. Nothing in your settings changes. Each project comes with its evidence (sessions, prompts, fresh tokens, files written, commits, its repos, the titles of its busiest sessions, its most distinctive words, and where its name came from) so you can see why it was suggested before you edit it. Projects are listed busiest first, by sessions; `--sort prompts`, `tokens`, `files` or `commits` sorts them by that count instead, the others breaking ties. All counts cover the window only: prompts and tokens on its days, commits written in it. Next to the JSON it writes a Markdown report of the same draft (`suggest.json` → `suggest.md`): an overview table of the projects, a section per project with its paths and evidence, the groups not suggested and why (with a container's unclaimed folders), and the rule with the parameter values used.

- **Evidence.** A session counts for the repos it wrote files in (Claude Code's `Edit`, `MultiEdit`, `Write` and `NotebookEdit` calls, Codex's `apply_patch`), by share of its writes; one that wrote nothing counts for the folder it ran in. Commits count for their repo. Titles are Claude Code's `ai-title` (a rename beats it) and Codex's thread names; prompt words are counted, never kept.
- **Grouping.** Repos whose folder names start alike (`flows`, `flows-cloud`, `flows_private`) form one project; a generic name like `api` or `web` groups only with its siblings (`acme/api` and `globex/api` stay apart).
- **Containers.** A repo named `org`, `docs`, `notes`, `wiki`, `handbook`, `knowledge` or `research` is a container, not a project: a strategy or notes folder covering several projects. A file written in it counts for the project a folder on its path names (`org/strategy/TigerFlows/pricing.md` → Flows, since `TigerFlows` ends with `flows`). Its other files, its sessions without such writes and its commits stay with the client. The container is listed under `minor`, with the folders whose files no project claimed (`unclaimed`): if one of them is a project, add it yourself. A folder joins the repos it holds when one name contains the other (`TigerGrid` holds `grid`), and a project joins a busier one when a third of its sessions name it.
- **Names and clients.** A project is named after the spelling its titles and prompts use, CamelCase first (`TigerGrid` over `tigergrid`); without one, after its folder. Its client is the first folder below the git root that holds its repos (`~/develop/acme/api` → `acme`), archive folders aside. Projects with fewer than 2 sessions and 5 commits, containers, and folders that hold several projects are listed as `minor`, each with the reason.

The thresholds are rule parameters (`suggestMinSessions`, `suggestMinCommits`, `suggestJoinPercent`); the full rule is `suggest.project` in [`src/rules/registry.ts`](src/rules/registry.ts). How the draft is made, step by step with diagrams: [docs/SUGGEST.md](docs/SUGGEST.md). The draft names your folders, repos and session titles, so read it before you share it. Projects you keep go in the settings file's [`projects`](#config-file); the next draft keeps them as you wrote them.

SVGs follow the viewer's `prefers-color-scheme`. Each metric has its own colour: lime (prompts), blue (sessions), violet (tokens), mint (commits), rose (AI-assisted commits). Light ramps run from pastel tag fills to saturated tag text; dark ramps go from dim tints to neon on a near-black card. Colours live in `PALETTES` / `THEME` in `src/grid.ts`.

### Config file

Settings you'd otherwise pass on every run go in `~/.config/tigergrid/config.json` (`$XDG_CONFIG_HOME/tigergrid/config.json` if you set that variable; `--config <file>` reads another file). [`config.example.json`](config.example.json) has every key:

| Key         | Same as            | Default                                     |
| ----------- | ------------------ | ------------------------------------------- |
| `gitRoots`  | `-r, --git-root`   | `["~"]`: your home directory, 4 levels deep |
| `authors`   | `-a, --author`     | your `git config user.email`                |
| `claudeDir` | `--claude-dir`     | `["~/.claude/projects"]`                    |
| `codexDir`  | `--codex-dir`      | `["~/.codex"]`                              |
| `rules`     | –                  | the defaults in `src/rules/params.ts`       |
| `projects`  | –                  | none: `--suggest` guesses every project      |

Every key is optional. **A flag beats the file, and the file beats the default.** A repeatable flag replaces the file's whole list rather than adding to it: with `"gitRoots": ["~/develop", "~/work"]` in the file, `-r ~/oss` searches `~/oss` only.

Paths may start with `~` for your home directory; a relative path is relative to the config file's directory. `authors` are `git log --author` patterns, so a commit counts if its author name or email matches any of them, which is how you count commits made under a work and a personal email. **Listing authors replaces your `git config user.email`; it doesn't add to it.** To count your global email as well, list it too. Leave the key out to count only your `git config user.email`. `-a` works the same way.

**Transcripts in more than one place.** `claudeDir` and `codexDir` take a list, so you can count sessions kept on another partition too, such as another system's home: `"claudeDir": ["~/.claude/projects", "/mnt/data/home/you/.claude/projects"]`. A single path without the list still works. A transcript at the same path in two of the folders, a copy, counts once, from the first folder listed. A folder that doesn't exist, such as a partition that isn't mounted, is skipped.

**Rule parameters.** `"rules": {"params": {"gapMinutes": 45}}` changes a number the report's rules use; the others keep their defaults. The parameters are `gapMinutes` (the longest quiet gap within one sitting, default 30), `graceMinutes` (how long after a sitting a commit still counts as made during it, 30), `repoScanDepth` (how many folders deep the repo search goes, 4), `shortIdLength` (session id characters printed, 8), and for [`--suggest`](#suggested-projects) `suggestMinSessions` (2), `suggestMinCommits` (5) and `suggestJoinPercent` (33). Each must be a whole number no smaller than its minimum, and the report prints the values it used.

**Projects.** `"projects": [{"name": "TigerGrid", "client": "Lemontiger", "aliases": ["TigerTrack", "track"]}]` names projects yourself, for [`--suggest`](#suggested-projects); only `name` is needed. A repo or folder named like the project or one of its `aliases` (compared without case, `-` or `_`) is counted for it, and so is a group the draft would have named that way, which is how a renamed project (`TigerTrack` → `TigerGrid`) takes its old evidence. A file in a container counts for it when a folder on its path is or ends with its name or an alias. `paths` are optional folders (`"~/code/acme/flows/**"` or without `/**`); everything below one counts for the project, the deepest path winning, which catches folders whose names say nothing. Its `client` beats the first-folder guess. A project you name is never minor or joined into another, and a name or alias may belong to one project only. Nothing but `--suggest` reads `projects` yet.

The file has to be valid JSON (no comments, no trailing commas). A missing default file is fine; anything else wrong with it, such as broken JSON, an unknown key, an empty list or a value of the wrong type, stops the run with an error naming the file and the key. So does a `--config` file that doesn't exist.

## Sources and counting rules

| Source      | Location                                                                                   | Notes                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | `~/.claude/projects/**/*.jsonl` (`--claude-dir`, repeatable)                               | Prompts = human user turns (no tool results, slash-command echoes, meta or sidechain messages). Usage is deduplicated by message id because one response spans several lines.                          |
| Codex       | `~/.codex/sessions`, `~/.codex/archived_sessions` (`--codex-dir` sets the `~/.codex` part, repeatable) | Prompts = `task_started` turns outside sub-agent threads; sub-agent threads add their tokens only. Rollouts Codex has compressed (`.jsonl.zst`) are read too; one kept both ways counts once. Threads listed in `external_agent_session_imports.json` are skipped: they are copies of Claude Code sessions, already counted at the source. `bun run codex-check` shows the decision for each rollout. |
| git         | repos up to 4 levels under `--git-root` (default `~`), and their submodules at any depth | Filtered by `--author` (default `git config user.email`; given authors replace it), deduplicated by hash across worktrees. "AI-assisted" = an agent `Co-Authored-By` trailer or a `Generated with …` footer. |

**Finding repos.** Every directory up to 4 levels under each git root is checked for a `.git`. Finding a repo doesn't stop the walk, so repos nested inside another repo (a polyrepo's checkouts, say) are found too, as long as they're within those 4 levels. Each repo's `.gitmodules` is then followed: every checked-out submodule counts, and so do its own submodules, however deep they sit. Submodules that were never checked out have no history locally and are skipped. Hidden directories and `node_modules`, `vendor`, `dist`, `build`, `.venv`, `Pods`, `DerivedData` and `target` are not walked into, though a submodule placed in one is still followed. A repo reached twice, through overlapping roots or as a submodule inside the 4 levels, counts once.

`tokens` means fresh tokens: uncached input + cache writes + output. Cache reads are excluded because they would swamp everything else.

## The npm package

The npm package is the parsers, for Node.js 22.17 or newer. The CLI and the TUI aren't in it: they ship as the [standalone binaries](#standalone-binaries), or run from source with Bun.

```ts
import { loadSources } from 'tigergrid';

const { days } = await loadSources({ withGit: true, gitRoots: ['/path/to/repos'] }, '2026-01-01');
for (const [date, day] of days) console.log(date, day.prompts.claude + day.prompts.codex, day.commits);
```

| Export                                         | What it does                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `loadClaude(days, since, root?)`               | Adds Claude Code transcripts from `since` (a `YYYY-MM-DD` day key) to `days`; returns files read |
| `loadCodex(days, since, home?)`                | The same for Codex rollouts                                                                      |
| `loadGit(days, since, roots, authors)`         | The same for commits by `authors` in the repos under `roots`; returns repos read                 |
| `loadSources(options, since)`                  | All three in parallel, as the CLI runs them; returns the days, each session and commit (`activity`), and what was read |
| `CLAUDE_PROJECTS`, `CODEX_HOME`                | The default locations                                                                            |
| `Day`, `Days`, `Tool`, `LoadOptions`, `Loaded`, `Activity`, `Session`, `SessionDay`, `Commit` | Types                                                    |

The counting rules are the ones under [Sources and counting rules](#sources-and-counting-rules). `bun run build:lib` builds the package into `dist/lib` (packing builds it too). `bun run test:lib` installs it into a scratch project, runs it under Node.js against the fixtures, and type-checks a strict NodeNext consumer against its declarations; CI runs that on Node.js 22.17 and 24.

Grid resolves agent activity to repositories and [suggests](#suggested-projects) how they group into
projects; you confirm or correct that in the settings file. The library doesn’t export this grouping.
The daily export still uses shortened working-directory labels. `loadSources` also returns each session (folder, branches, active times,
per-day prompts and tokens per model) and each commit (repo, time, subject, AI flag, issue references),
and the [Markdown report](#markdown-report) resolves sessions to repos from them; its grouping into
projects is a folder-based one for reading the report, not the one in your settings file.

## Standalone binaries

Each [release](https://github.com/tigergrid/tigergrid/releases) has single-file executables that need neither Bun nor Node.js, plus `SHA256SUMS`:

```sh
curl -fsSL https://github.com/tigergrid/tigergrid/releases/latest/download/tigergrid-linux-x64 -o tigergrid
chmod +x tigergrid
./tigergrid --version
```

| Binary                   | Platform               |
| ------------------------ | ---------------------- |
| `tigergrid-darwin-arm64` | macOS on Apple silicon |
| `tigergrid-linux-x64`    | Linux x86-64 (glibc)   |
| `tigergrid-linux-arm64`  | Linux ARM64 (glibc)    |

On macOS, download with `curl` as well: the binaries aren't notarized, so Gatekeeper blocks one that a browser downloaded (`xattr -d com.apple.quarantine tigergrid` lifts that).

In CI there are no agent transcripts, only git history. Check out the full history (`actions/checkout` fetches a single commit unless `fetch-depth: 0`), point `--git-root` at the checkout (the default is the home directory), and pass `--author` to count one person's commits; a runner has no `git config user.email`, so without it every author counts. For example: `./tigergrid --json --git-root . --author dev@example.com > activity.json`.

**Releasing:** bump `version` in `package.json`, commit, and push a matching tag (`git tag v1.2.0 && git push origin v1.2.0`). CI fails the run if the tag and `package.json` disagree, runs every job, and publishes the binaries it built and tested, with `SHA256SUMS`, as the GitHub Release for that tag. The npm package isn't published by CI.

**Building:** `bun run build` compiles all three into `dist/`, plus `dist/SHA256SUMS`; `bun scripts/build.ts bun-linux-x64` builds a single target. `tigergrid --version` prints the version and the commit the binary was built from (`-dirty` if the working tree had uncommitted changes). Compiled binaries ignore `.env` and `bunfig.toml` files in the directory they run from. CI builds and smoke-tests each binary on matching hardware and attaches them to the run; on a tag, they become the release.

`bun run smoke` does the same on your machine: it builds all three, runs the one matching your OS and CPU natively and the Linux ones in Docker containers of their architecture (`debian:bookworm-slim`, emulated where the CPU differs), and checks `--version`, the fixture numbers, the terminal output and an SVG in each cell style. `bun scripts/smoke.ts bun-linux-x64` checks a single target; CI runs it that way on each platform. Targets that can't run locally, like the macOS binary on Linux, are skipped.

## Development

```sh
bun test              # unit tests per module + end-to-end CLI runs against the fixtures
bun run check         # typecheck src/, test/ and types/
bun run lint          # type-aware ESLint with the conventions in docs/CONVENTIONS.md
bun run format        # Prettier (format:check only checks)
bun run precommit     # all four, as the husky pre-commit hook runs them
bun run contracts     # check this machine's transcripts against src/contracts (exit 1 on a misfit)
bun run codex-check   # per Codex rollout: imported or not, sub-agent or not, first timestamp, record counts
bun run reference     # write out/reference.json: the rules, parameters and source contracts as JSON
```

TypeScript provides type checking and typescript-eslint support. Exported types live in `types/`; transcript records are read as `unknown` and narrowed through `src/json.ts`.

The fixtures in [`test/fixtures/`](test/fixtures/README.md) are a small fictional week of activity, with every expected number written down so you can check the tests against them.

**Source contracts.** Claude Code and Codex transcripts are undocumented and change with releases. [`src/contracts/`](src/contracts/) says what the parsers read from each source: the record kinds, every field with its type and meaning, the kinds deliberately skipped, and the tool versions it was checked against, each with a fixture of real record shapes (values redacted) in `test/fixtures/contracts/`. git's commands are built from `src/contracts/git.ts`. `bun run contracts` checks the transcripts on your machine: a kind the contract doesn't know is listed as new; a read record with a missing field or the wrong type is a failure. When a release changes the format, update the contract, add a fixture for the new version range, and the tests hold the parser to it.

**Codex check.** `bun run codex-check [codex-home ...]` (default `~/.codex`) prints one line per rollout file with what the Codex loader decides on: whether it skips the thread as an import from Claude Code, whether it is a sub-agent thread, its first timestamp and how many records of each kind it holds. Use it when a Codex count looks wrong. It reads `.jsonl.zst` rollouts too, and finds rollouts and imports with the loader's own functions (`rolloutFiles`, `importedThreadIds`).

**Reference.** `bun run reference` writes the rules registry and the source contracts as one JSON file ([`src/reference.ts`](src/reference.ts)). Each release attaches it as `reference.json`; the docs at docs.tigergrid.dev render it, so the docs describe exactly what that release does.

## Known limits

- Claude Code deletes transcripts after `cleanupPeriodDays` (default 30), so history only goes back as far as you've kept it. Raise that setting if you want a full year.
- Codex's legacy→paginated history migration restamped some old threads with the migration time. Imported threads are filtered out; any remaining native ones show up on the migration date.
- Colour levels are GitHub-style quartiles, ranked over every active day in your history for that metric, not just the window, so colours are relative to your own activity. A day keeps its colour whatever the window, terminal width or scroll position; only the tool filter and git on/off, which change the counts, can change it. To rank against all history, every run reads all of it (on a machine with 77 repos and history back to 2017, as fast as reading one year), and the window only picks what's drawn and counted.

## License

[Apache-2.0](LICENSE).
