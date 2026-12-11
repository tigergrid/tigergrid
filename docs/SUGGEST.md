# Suggested products: how the draft is made

`tigergrid --suggest <file>` and `bun run suggest` write a first draft of your clients and products as JSON, and a Markdown report of the same draft next to it (`suggest.json` → `suggest.md`). Nothing in your settings changes. What the draft contains is in the [README](../README.md#suggested-products). This page shows the rules that make it, step by step.

| File | Purpose |
|---|---|
| `src/sources/claude.ts`, `src/sources/codex.ts` | The loaders: besides counts, each session's title, the files it wrote and the words of its prompts |
| `src/terms.ts` | Splits prompt text into words; counts written files |
| `src/suggest.ts`, `types/suggest.ts` | The rule `suggest.product`: from evidence to clients, products and minor groups |
| `src/suggest-report.ts` | Writes the draft as Markdown |
| `src/rules/registry.ts`, `params.ts`, `dictionaries.ts` | The rule's wording, its parameters and its name lists |
| `src/cli.ts` (`--suggest`) | Builds the draft, writes the `.json` and the `.md` |

The draft is a guess for a person to edit. It decides nothing. Products named in the settings file's `products` (name, and optionally client, aliases and paths) are kept as written and given what matches them; see steps 2, 4 and 6.

## 1. Data flow: from sources to the draft

The loaders fill the same `Activity` the report uses, in the same pass. `--suggest` reads three more things per session from it: the title, the files the session wrote, and the words of its prompts.

```mermaid
flowchart LR
    subgraph Sources
        CL[Claude Code transcripts]
        CX[Codex rollouts<br/>and session_index.jsonl]
        GR[git repos under the git roots]
    end

    subgraph Loaders["loaders (one pass per source)"]
        LC[loadClaude]
        LX[loadCodex]
        LG[loadGit]
    end

    CL --> LC
    CX --> LX
    GR --> LG

    LC --> ACT
    LX --> ACT
    LG --> ACT
    ACT[(Activity<br/>sessions + commits + repos)]

    subgraph suggest["--suggest"]
        SP[suggestProducts<br/>rule suggest.product]
        SR[suggestionReport]
    end

    ACT --> SP
    PAR[(rule parameters<br/>from the settings file)] --> SP
    PRD[(your products<br/>from the settings file)] --> SP
    SP -- Suggestion --> JS[suggest.json<br/>the draft to edit]
    SP -- Suggestion --> SR
    SR --> MD[suggest.md<br/>the draft to read]
```

### What each session contributes

| Evidence | Claude Code | Codex |
|---|---|---|
| **Title** | The last `custom-title` record, else the last `ai-title` | `thread_name` in `session_index.jsonl` |
| **Files written** | `file_path` or `notebook_path` of `Edit`, `MultiEdit`, `Write` and `NotebookEdit` calls | The `*** Add/Update/Delete File:` and `*** Move to:` lines of `apply_patch` calls, relative paths resolved against the session's folder |
| **Prompt words** | The text of human prompts | `user_message` events |
| **Prompts and tokens per day** | As counted for the graph | As counted for the graph |
| **Folder** | The session's working folder | The session's working folder |

A word starts with a letter, may hold digits, `-` and `_`, and has at least three characters. Commits come from git, as for every other output.

## 2. Concepts: what the rule builds

```mermaid
classDiagram
    direction LR

    class Session {
        folder
        title
        writes: path to count
        terms: word to count
        days: prompts per day
    }
    class Commit {
        repo
        day
    }
    class Unit {
        path: a repo or folder
        sessions: session to share
        writes
        written: session to files
        commits
    }
    class Group {
        stem
        name
        named: where the name came from
        merged: what joined it
        configured: your product, if it is one
    }
    class ConfiguredProduct {
        name
        client?
        aliases?
        paths?
    }
    class Suggestion {
        note
        since, until
        clients
    }
    class SuggestedProduct {
        name
        client
        aliases
        paths
    }
    class ProductEvidence {
        sessions, prompts, tokens
        writes, commits
        repos
        titles
        terms
        named, merged
    }
    class Minor {
        name, paths
        sessions, commits
        why
        unclaimed folders
    }

    Session "1" --> "*" Unit : a share of it
    Commit "*" --> "1" Unit : counts for its repo
    Group "1" *-- "*" Unit
    ConfiguredProduct "1" --> "1" Group : starts one, never joined away
    Group ..> SuggestedProduct : enough evidence
    Group ..> Minor : otherwise
    Suggestion "1" *-- "*" SuggestedProduct
    Suggestion "1" *-- "*" Minor
    SuggestedProduct "1" *-- "1" ProductEvidence
```

A **unit** is a place evidence lands on: a repo, or a folder. A **group** is a product in the making: units under one name. Each product in the settings file's `products` (a **configured product**) starts a group of its own before any evidence is grouped. A session can be split over several units, each with a share between 0 and 1, so a session that wrote in two repos counts half for each.

## 3. The steps

```mermaid
flowchart LR
    S1[1 Evidence<br/>onto units] --> S2[2 Your products,<br/>then group by stem]
    S2 --> S3[3 Name<br/>each group]
    S3 --> S4[4 Join<br/>groups]
    S4 --> S5[5 Split<br/>containers]
    S5 --> S6[6 Products,<br/>minor, clients]
```

Only sessions with a day in the window, and commits written in it (by author date), take part. A repo's older commits don't count, so a long-lived repo shows far fewer commits than `git rev-list --count`; `-w` widens the window.

### Step 1: evidence onto repos and folders

Where a session wrote files says more about what it worked on than where it was started. So written files come first, and the folder only counts for sessions that wrote nothing.

```mermaid
flowchart TD
    S([session in the window]) --> W{wrote files<br/>in a repo or<br/>below its own folder?}
    W -- yes --> SH[each such repo or folder gets<br/>share = its files / all such files]
    W -- no --> F{folder recorded,<br/>not the home folder<br/>or above it?}
    F -- no --> NONE[counts nowhere]
    F -- yes --> R{folder inside<br/>a scanned repo?}
    R -- yes --> IR[innermost repo, share 1]
    R -- no --> H{folder holds repos<br/>or lies below a git root?}
    H -- yes --> OF[the folder itself, share 1]
    H -- no --> NONE

    C([commit in the window]) --> CR[its repo, one commit]
```

A folder below a git root counts even when it is no longer a repo or no longer exists, so a product whose repo was moved or deleted keeps its sessions. A session in `~/Downloads` counts nowhere.

### Step 2: your products, then grouping by stem

**Your products first.** Each product in the settings file's `products` takes the units below one of its `paths` (the deepest path wins when two products' paths nest) and the units whose folder name is its name or one of its `aliases`, compared without case, `-` or `_`. Those units don't group by stem. Only `name` is required:

```json
"products": [
	{ "name": "TigerGrid", "client": "Lemontiger", "aliases": ["TigerTrack"] },
	{ "name": "Billing", "paths": ["~/work/acme/legacy-invoicing/**"] }
]
```

Aliases are how a renamed product keeps its history: with `TigerTrack` as an alias, the old `TigerTrack` group joins TigerGrid in step 4. Paths are for folders whose names say nothing about the product; a path is a folder, written with or without `/**`.

The **stem** of a folder name is the part that names its product: lower case, the first part (split at `-`, `_`, `.`) of three letters or more that isn't like `old`, `new`, `tmp`, `test`, `legacy`, `private`, `copy` or `backup`.

| Folder | Stem |
|---|---|
| `flows`, `flows-cloud`, `flows_private` | `flows` |
| `ai-citations` | `citations` |
| `OLD_steps` | `steps` |
| `grid` | `grid` |

Units with the same stem form one group, wherever they are. A **generic name** (`genericNames`, such as `api`, `web`, `app`, `services` or `design`) and a **container name** (`containerNames`, such as `org`, `docs` or `notes`) say nothing about the product, so they group only with their siblings: `acme/api` and `globex/api` stay apart.

```mermaid
flowchart TD
    U([unit]) --> P{below one of<br/>your products' paths?}
    P -- yes --> YP[that product's group<br/>the deepest path wins]
    P -- no --> A{folder name is your product's<br/>name or an alias?}
    A -- yes --> YA[that product's group]
    A -- no --> ST[stem of its folder name]
    ST --> G{generic or<br/>container name?}
    G -- no --> K1[group key = stem<br/>all flows-like folders together]
    G -- yes --> K2[group key = parent folder + stem<br/>only siblings together]
```

### Step 3: naming

A group is named the way its sessions write it. Its titles and prompts are searched for words whose spelling-free form (no case, no `-` or `_`) is the stem or contains it. A title word weighs 3, a prompt word 1, each times the session's share.

```mermaid
flowchart TD
    G([group]) --> T[words in its titles and prompts<br/>that are the stem or contain it]
    T --> A{any with weight 1 or more?}
    A -- yes --> B[best form: weight × length^0.5<br/>so TigerGrid can beat grid]
    B --> SP[its spelling: CamelCase over<br/>Capitalised over lower case,<br/>then the most used]
    A -- no --> FN[the folder named like the stem,<br/>else the shortest folder name]
```

Your products aren't named: they keep the name you wrote. The draft says where each name came from (`named`), for example “TigerGrid” in titles and prompts (weight 41), or its folder's name.

### Step 4: joins

Four joins, in this order. Containers (step 5) take part in none of them. Your products keep their names and are never joined into another group.

```mermaid
flowchart TD
    A([groups]) --> J0{name or stem is your product's<br/>name or an alias?}
    J0 -- yes --> M0[join your product]
    J0 -- no --> J1
    M0 --> J1{same name?<br/>generic names excepted}
    J1 -- yes --> M1[join: same name]
    J1 -- no --> J2
    M1 --> J2{a folder's group holds<br/>all of another group's repos,<br/>and one name contains the other?}
    J2 -- yes --> M2[join into the folder's group<br/>the longer name wins]
    J2 -- no --> J3
    M2 --> J3{at least suggestJoinPercent<br/>of a group's sessions name<br/>a busier group or your product,<br/>more often than their own?}
    J3 -- yes --> M3[join the busier group]
    J3 -- no --> DONE([groups after joins])
    M3 --> DONE
```

- **Your product's name or alias.** The group named `TigerTrack` joins TigerGrid when `TigerTrack` is one of its aliases (`TigerTrack (an alias in your settings)`); a group with your product's own name joins it as `same name`.
- **Same name.** `flows` here and `Flows` there are one product.
- **Folder holds repos.** `TigerGrid/` holds `grid`; the names nest, so `grid` joins `TigerGrid`. A folder holding `hq` doesn't take it by this rule: `hq` isn't part of `TigerGrid`'s name.
- **Sessions name it.** If 33 % (the default of `suggestJoinPercent`) of `hq`'s sessions say `TigerGrid` in their title or prompts, and fewer say `hq`, `hq` joins `TigerGrid`. Busier means a higher sessions × 10 + commits; the target's name must have four letters or more. Quiet groups go first, so a chain joins into the busiest. Your products are targets however quiet they are, and their aliases count as their names: a group whose sessions mostly say `TigerTrack` joins TigerGrid.

Every join is recorded in the product's `merged` evidence, with its reason (`hq (50% of its sessions name “TigerGrid”)`).

### Step 5: containers

A repo whose whole folder name is a **container name** (`org`, `docs`, `doc`, `notes`, `wiki`, `handbook`, `knowledge`, `research`) is a container: a company's strategy or notes repo, covering several products. It isn't suggested as a product. Instead, each file written in it is given to the product a folder on its path names.

```mermaid
flowchart TD
    F([file a session wrote in a container]) --> P[folders between the container and the file,<br/>shallowest first]
    P --> N{a folder is a product's name or stem,<br/>or ends with it?}
    N -- yes --> MV[the file goes to that product:<br/>a unit at that folder,<br/>with share × this file's part<br/>of the session's files there]
    N -- no --> ST[the file stays with the container,<br/>its folder listed as unclaimed]
```

| File written | Goes to |
|---|---|
| `acme/org/strategy/02.AcmeFlows/pricing.md` | Flows: `02.AcmeFlows` ends with `flows` |
| `acme/org/strategy/Flows/notes.md` | Flows: the folder is the name |
| `acme/org/strategy/03.Widgets/idea.md` | stays: no product is called Widgets |
| `acme/org/plan.md` | stays: no folder on its path |

Your products' aliases count as names here, so a renamed product takes its old folders (`00.TigerTrack` → TigerGrid when `TigerTrack` is an alias).

A name must have four letters or more to match by its ending; the longest matching name wins. Matching works with or without numbered folders, and a folder that names no product never founds one: the container's entry lists it under `unclaimed` (up to two folders deep, the 8 with the most writes), so a person can decide. Sessions that wrote nothing in a product folder, and the container's commits, stay with the container.

### Step 6: products, minor groups and clients

```mermaid
flowchart TD
    G([group after joins and splits]) --> Y{your product?}
    Y -- yes --> YP[product, whatever its evidence]
    YP --> YC{client in your settings?}
    YC -- yes --> PY[client = yours]
    YC -- no --> CL
    Y -- no --> C{container?}
    C -- yes --> MC[minor: a container<br/>named with its client, as acme org<br/>with its unclaimed folders]
    C -- no --> O{a folder holding the repos<br/>of two or more other groups?}
    O -- yes --> MO[minor: holds several products<br/>an organisation folder]
    O -- no --> E{fewer than suggestMinSessions sessions<br/>and fewer than suggestMinCommits commits?}
    E -- yes --> ME[minor: too little evidence]
    E -- no --> P[product]
    P --> CL{its repos' first folders<br/>under a git root, archives aside,<br/>all the same?}
    CL -- yes --> PC[client = that folder]
    CL -- no --> PN[no client]
```

- **Client.** The first folder below the git root that holds a product's repos, for example `acme` for `~/code/acme/flows`. A folder whose name contains `archive` is never a client, so an archived copy at `~/code/archive/flows` doesn't keep Flows from being acme's; a repo right in the git root has none. Products whose repos sit under different first folders get no client. A product in your settings with a `client` gets that one.
- **Your products.** They are always products, never minor, even with no evidence in the window. Their name is yours (`named` says “your settings”), their aliases come first, and their paths are yours plus the folders found.
- **Order.** Products are listed busiest first by the count `--sort` names: `sessions` (the default), `prompts`, `tokens` (fresh tokens), `files` (files written) or `commits`; the other counts break ties, in that order. Minor groups have only sessions and commits, so they sort by commits when `commits` is chosen and by sessions otherwise. The draft records the choice as `sort`, and the report's overview marks the column with ↓.
- **Prompts and tokens.** Each session's prompts and fresh tokens on its days in the window, times its share in the product, so a session that started before the window counts only its later days.
- **Aliases.** A product's other folder names, and spellings of its name with a weight of 2 or more.

### Distinctive words

Each product lists up to 8 words that are frequent in its sessions and rare in other products': a word's weight times log(groups with words / groups using it). Words shorter than four letters and `stopWords` (common English words) are left out, and spellings of one word count once.

## 4. Parameters and lists

| Name | Default | Meaning |
|---|---|---|
| `suggestMinSessions` | 2 sessions | Fewer sessions than this, and too few commits, make a group minor |
| `suggestMinCommits` | 5 commits | Fewer commits than this, and too few sessions, make a group minor |
| `suggestJoinPercent` | 33 percent | The share of a group's sessions that must name a busier group for it to join |
| `--sort` (flag) | `sessions` | What products are sorted by: `sessions`, `prompts`, `tokens`, `files` or `commits` |
| `genericNames` | `api`, `web`, `app`, `services`, `design`, … | Folder names that group only with their siblings |
| `containerNames` | `org`, `docs`, `doc`, `notes`, `wiki`, `handbook`, `knowledge`, `research` | Repos that cover several products |
| `stopWords` | about 110 English words | Left out of distinctive words |
| `writeTools` | `Edit`, `MultiEdit`, `Write`, `NotebookEdit` | Claude Code tools whose calls count as files written |

The parameters can be changed in the settings file (`"rules": {"params": {"suggestJoinPercent": 50}}`); the lists live in `src/rules/dictionaries.ts`. The Markdown report prints the values it used.

## 5. What happens on `--suggest`

```mermaid
sequenceDiagram
    participant U as CLI
    participant L as loadSources
    participant S as suggestProducts
    participant R as suggestionReport
    participant FS as disk

    U->>L: options
    L-->>U: activity with titles, writes, terms
    Note over U: window = since to until<br/>the last N weeks
    U->>S: activity, since, until, home, sort, your products, params
    S-->>U: Suggestion
    U->>FS: file.json
    U->>R: Suggestion, generated, version, params
    R-->>U: Markdown text
    U->>FS: file.md
    Note over U: the graph is drawn as usual,<br/>the settings file is only read
```

## 6. The report's sections

```mermaid
flowchart LR
    MD[suggest.md] --> H[Header: window, version, counts,<br/>counts cover the window only]
    MD --> OV[Overview]
    MD --> PR[Products]
    MD --> NS[Not suggested]
    MD --> HW[How products were suggested]

    OV --> OV1[One row per product, busiest first:<br/>client, sessions, prompts, tokens,<br/>files written, commits, paths]
    OV --> OV2[Clients with their product counts]
    PR --> P1[Per product: client, name source, aliases]
    PR --> P2[What joined it]
    PR --> P3[Paths with sessions, files, commits]
    PR --> P4[Busiest session titles, distinctive words]
    NS --> N1[Each minor group with its reason]
    NS --> N2[A container's unclaimed folders]
    HW --> H1[The rule, rendered with<br/>the parameters used]
```

The draft and its report name your folders, repos and session titles, so read them before you share them.
