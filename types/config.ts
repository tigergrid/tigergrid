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
	/** Like `--claude-dir`. */
	claudeDir?: string;
	/** Like `--codex-dir`. */
	codexDir?: string;
}
