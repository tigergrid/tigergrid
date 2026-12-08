import type { GitCommandContract } from '../../types/contracts';

// What src/sources/git.ts asks git for and how it reads the answer. The parser builds its commands
// from these formats and separators, so the contract and the code can't disagree.

/** Between the fields of one commit. */
export const FIELD_SEPARATOR = '\x1f';
/** Between commits. */
export const RECORD_SEPARATOR = '\x1e';

/** `git log` over all branches, remotes and tags: one record per commit. */
export const GIT_LOG: GitCommandContract = {
	format: '%H%x1f%aI%x1f%B%x1e',
	fields: [
		{ placeholder: '%H', meaning: 'The full commit hash: commits are deduplicated by it across clones and worktrees.' },
		{ placeholder: '%aI', meaning: 'The author time, strict ISO 8601 with offset: its local day is the commit’s day.' },
		{
			placeholder: '%B',
			meaning: 'The raw message: its first line is the subject; trailers and footers mark AI commits; issue references.'
		}
	],
	use: 'Commits per day, AI co-authored commits, issue references (rules commit.ai, commit.issue).'
};

/** `git log --shortstat`: each hash, then its "N files changed, N insertions(+), N deletions(-)" line. */
export const GIT_SHORTSTAT: GitCommandContract = {
	format: '%x1e%H',
	fields: [{ placeholder: '%H', meaning: 'The full commit hash; the summary line follows it.' }],
	use: 'Lines added and removed per commit, for the Markdown report only.'
};

/** The numbers in a `--shortstat` summary line; a commit that adds or removes nothing omits that part. */
export const SHORTSTAT = { added: /(\d+) insertion/, removed: /(\d+) deletion/ } as const;

/** `git config --file .gitmodules --get-regexp`: one `submodule.<name>.path <path>` line per submodule. */
export const SUBMODULE_PATHS = String.raw`^submodule\..*\.path$`;
