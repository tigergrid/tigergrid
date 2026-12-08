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
}
