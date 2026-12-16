# The Markdown report: how it's assembled

`tigergrid --md <file>`, `/md [file]` in the TUI and `bun run md` write a Markdown report of the window and the graph as an SVG next to it. What the report contains, and the linking rules in words, are in the [README](../README.md#markdown-report). This page shows how it's built.

| File | Purpose |
|---|---|
| `src/sources/*.ts` | The loaders: per-day counts into `Days`, sessions and commits into `Activity`, in the same pass; `dirs.ts` lets the Claude Code and Codex loaders read several folders |
| `src/activity.ts`, `types/activity.ts` | The session and commit records, and issue references in commit messages |
| `src/projects.ts`, `types/report.ts` | The semantic layer: groups the window's sessions and commits into projects and links commits to sessions |
| `src/markdown.ts` | Writes the report's text |
| `src/report.ts` (`writeMarkdown`) | Reads line counts, builds the report, writes the `.md` and its `.svg` |

The grouping into projects is folder-based and meant for reading the report; it isn't a canonical definition of a project. The `projects` named in the settings file are a separate grouping that only `--suggest` reads ([SUGGEST.md](SUGGEST.md)).

## 1. Data flow: from sources to the report

`Days` and `Activity` are filled in the same pass from the same records, so everything that is only counted (graph, CSV, JSON, and the report's summary and months) agrees by construction. Only what needs linking (projects, sessions, commits, models) comes from `buildReport`.

Claude Code and Codex are each read from one folder or several (`claudeDir`, `codexDir`), such as another system's home on a mounted partition. A transcript at the same path in two of them is a copy and is read from the first only, so nothing downstream sees it twice. The report's header lists every folder scanned.

```mermaid
flowchart LR
    subgraph Sources
        CL[Claude Code transcripts<br/>each claudeDir folder<br/>default ~/.claude/projects]
        CX[Codex rollouts<br/>each codexDir home<br/>default ~/.codex]
        GR[git repos under the git roots<br/>plus submodules]
    end

    subgraph loadSources["loadSources (one pass per source)"]
        LC[loadClaude]
        LX[loadCodex]
        LG[loadGit]
    end

    CL --> LC
    CX --> LX
    GR --> LG

    LC --> DAYS
    LX --> DAYS
    LG --> DAYS
    LC --> ACT
    LX --> ACT
    LG --> ACT

    DAYS[(Days<br/>per-day counts)]
    ACT[(Activity<br/>sessions + commits)]

    DAYS --> GRAPH[graph, stats, SVG]
    DAYS --> JSON[--json]
    DAYS --> CSV[--csv]

    subgraph writeMarkdown
        LS[lineStats<br/>git log --shortstat<br/>window repos only]
        BR[buildReport<br/>the semantic layer]
        MR[markdownReport]
        WS[writeSvg]
    end

    ACT --> LS
    ACT --> BR
    LS -- lines per hash --> BR
    BR -- Report --> MR
    DAYS -- totals, months --> MR
    GRAPH -. View .-> WS
    MR --> MD[report.md]
    WS --> SVG[report.svg]
    MD -. links .-> SVG
```

## 2. Concepts: what the loaders record and what the report builds from it

```mermaid
classDiagram
    direction LR

    class Activity {
        sessions: Map
        commits: Commit[]
        repos: string[]
        roots: string[]
        authors: string[]
    }
    class Session {
        id
        tool: claude or codex
        folder
        branches
        first, last
        times: every record
    }
    class SessionDay {
        prompts
        tokens
        models: model to tokens
    }
    class Commit {
        hash
        repo
        time, day
        subject
        ai
        issues
    }
    class LineStats {
        added
        removed
    }

    class Report {
        since, until
        totals: Counts
        issues
    }
    class Project {
        path, name
        kind: repo, umbrella or folder
        totals: Counts
        models
    }
    class ProjectRow {
        name relative to project
        isRepo
        gone
        Counts
        branches, issues
    }
    class SessionRow {
        prompts, tokens in window
        models in window
    }
    class ModelRow {
        model, tool
        sessions, tokens
    }

    Activity "1" o-- "*" Session
    Activity "1" o-- "*" Commit
    Session "1" *-- "*" SessionDay : per day
    Commit ..> LineStats : by hash

    Report "1" *-- "*" Project
    Report "1" *-- "*" ModelRow
    Project "1" *-- "*" ProjectRow : repos and folders
    Project "1" *-- "*" SessionRow : busiest first
    SessionRow --> Session : window part of
    SessionRow "1" --> "*" Commit : made during it
    ProjectRow ..> Commit : counts
```

## 3. Grouping: which project and row a session or commit lands in

```mermaid
flowchart TD
    S([session folder]) --> NF{folder recorded?}
    NF -- no --> NOF[project: no folder recorded]
    NF -- yes --> INR{inside a scanned repo?}
    INR -- yes --> RR[row = innermost repo]
    INR -- no --> FR[row = the folder itself]
    FR --> GONE{still on disk?}
    GONE -- no --> GF[row marked gone]
    GONE -- yes --> FR2[plain folder row]

    C([commit]) --> RR2[row = its repo]

    RR --> P
    RR2 --> P
    GF --> P
    FR2 --> P

    P{outermost anchor<br/>above the row?} -- found --> PA[project = that anchor]
    P -- none --> PS[project = the row itself]

    subgraph Anchors
        A1[umbrella: folder a session ran in,<br/>not in a repo, holding repos]
        A2[any scanned repo]
        X[never: home dir, git roots<br/>and anything above them]
    end
    A1 -.-> P
    A2 -.-> P
    X -.-x P
```

## 4. Linking a commit to a session

```mermaid
flowchart TD
    C([commit in repo R at time t]) --> W{commit day<br/>in window?}
    W -- no --> SKIP[ignored]
    W -- yes --> CAND[each window session with a folder F]
    CAND --> REL{F inside R?<br/>or R inside F,<br/>and F may group?}
    REL -- no --> NO[not a candidate]
    REL -- yes --> SPANS[activeSpans: record times<br/>split at gaps over 30 min]
    SPANS --> IN{t in a stretch,<br/>or up to 30 min after one?}
    IN -- no --> NO
    IN -- yes --> FIT[candidate]
    FIT --> PICK[deepest folder wins,<br/>then the latest start]
    PICK --> LINK[commit added to that session,<br/>row.inSession + 1]
    NO --> NONE[unlinked: counts only in its row]
```

## 5. What happens on `--md` or `/md`

```mermaid
sequenceDiagram
    participant U as CLI or TUI
    participant L as loadSources
    participant W as writeMarkdown
    participant G as git
    participant B as buildReport
    participant M as markdownReport
    participant FS as disk

    U->>L: options, ALL_HISTORY
    L-->>U: Loaded with days, activity, counts
    Note over U: window = since to until<br/>CLI: last N weeks, TUI: window on screen
    U->>W: file, loaded, view, settings
    W->>FS: writeSvg(name.svg)
    W->>G: lineStats(repos with commits in window)
    G-->>W: hash to added and removed
    W->>B: activity, since, until, context(home, exists, lines)
    B-->>W: Report
    W->>M: days, report, meta
    M-->>W: Markdown text
    W->>FS: name.md
    W-->>U: both paths
```

## 6. The report's sections and where each gets its data

```mermaid
flowchart LR
    MD[report.md] --> H[Header: window, scan, graph image]
    MD --> SU[Summary]
    MD --> MO[Month by month]
    MD --> PR[Projects]
    MD --> MOD[Models]
    MD --> RU[How this report links things]

    SU --> SU1[Agents per tool]
    SU --> SU2[Git: commits, AI share,<br/>made during a session, lines, issues]
    SU --> SU3[Activity: active days, streaks, busiest day]

    PR --> PR1[Overview: one line per project,<br/>up to 25]
    PR --> PR2[Up to 12 project sections]
    PR2 --> R1[Repos and folders table]
    PR2 --> R2[Models and issues]
    PR2 --> R3[Busiest sessions, top 10]
    PR2 --> R4[Commits made during them, top 15]

    DAYS[(Days)] -.-> SU1
    DAYS -.-> SU3
    DAYS -.-> MO
    DAYS -.-> SU2
    REP[(Report)] -.-> SU2
    REP -.-> PR
    REP -.-> MOD
```
