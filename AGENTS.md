# Agent Guidelines

TigerGrid's CLI, TUI and parsers. Usage and design are in `README.md`; coding rules are in `docs/CONVENTIONS.md`.

## Commits

- **Never run `git commit`, `git push` or `git merge` unless the maintainer asks for it in that same message.** Changes are reviewed in the editor before they are committed. Finishing a task, passing tests or an earlier "commit this" is not permission: a request to commit covers only the work that exists when it is made, not work done afterwards.
- `.claude/settings.json` makes Claude Code ask before git commands that commit, push, merge or discard work (`commit`, `push`, `merge`, `reset`, `clean`, `stash`, `checkout`, `restore`, `switch`, `rm`) and before `rm -r`, as a backstop.
- Work on `main`. Don't create branches or pull requests unless asked.
- When asked to commit, `bun run precommit` must pass (the Husky hook runs it). Messages are imperative, with conventional prefixes (`feat:`, `fix:`, `docs:`, `refactor:`).

## Issues

- **Issues never name commits.** No commit hashes, commit lists, "Commits so far" sections or "Done in <sha>" in issue bodies or comments, not even in issues filed after the work. Mapping commits to issues is what TigerGrid's recommender does; issues that list their own commits would make that a trivial dataset. The link goes one way only: a commit message may reference its issue (`#28`, `tigergrid/hq#21`), and agent-written commits should where the issue is known.
- An issue describes the work in its own words (summary, dates, tasks ticked off), not as a copy of its commit subjects.
