// The npm package's public API: the parsers that read Claude Code transcripts, Codex sessions
// and git history into per-day aggregates, and the rules they apply (src/rules), so other
// consumers read the same definitions. The CLI and the TUI aren't part of it; they ship as
// the standalone Bun binaries.
export { CLAUDE_PROJECTS, loadClaude } from './sources/claude';
export { CODEX_HOME, loadCodex } from './sources/codex';
export { loadGit } from './sources/git';
export { loadSources } from './load';
export { aiMarkers, ISSUE_PATTERNS, LISTS } from './rules/dictionaries';
export { DEFAULT_PARAMS, PARAMS, resolveParams } from './rules/params';
export { renderStatement, RULES } from './rules/registry';
export type { Day, Days, Tool } from '../types/days';
export type { Activity, Commit, Session, SessionDay } from '../types/activity';
export type { Loaded, LoadOptions } from '../types/cli';
export type { ListName, ListSpec, ParamName, Params, ParamSpec, Rule, RuleId, RulesConfig } from '../types/rules';
