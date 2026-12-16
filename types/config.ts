import type { RulesConfig } from './rules';

/**
 * The settings file (`~/.config/tigergrid/config.json` by default). Every key is optional and the
 * matching CLI flag overrides it. Once loaded, paths are absolute: `~` expanded, relative paths
 * resolved against the file's own directory.
 */
export interface Config {
	/** Directories to search for git repos, like repeated `--git-root` flags. */
	gitRoots?: string[];
	/** `git log --author` patterns, like repeated `--author` flags. */
	authors?: string[];
	/** Claude Code projects dirs, like repeated `--claude-dir` flags. The file may give one path or a list. */
	claudeDir?: string[];
	/** Codex home dirs, like repeated `--codex-dir` flags. The file may give one path or a list. */
	codexDir?: string[];
	/** Rule parameters to set instead of their defaults (`src/rules/params.ts`). */
	rules?: RulesConfig;
	/** Projects you name yourself; `--suggest` keeps them and counts what matches them for them. */
	projects?: ConfiguredProject[];
}

/**
 * A project in the settings file: a name, a client and its repos or folders. The report's `Project`
 * (`types/report.ts`) is another grouping, made from folders alone. Only the name is required: a
 * repo or folder named like the project or one of its aliases is counted for it, and so is
 * anything below one of its paths.
 */
export interface ConfiguredProject {
	name: string;
	/** Its client; else the one `--suggest` finds from its folders. */
	client?: string;
	/** Other names it goes or went by: folder names and earlier project names (`TigerTrack`). */
	aliases?: string[];
	/** Folders, absolute once loaded; written `~/code/acme/flows` or `~/code/acme/flows/**`. */
	paths?: string[];
}
