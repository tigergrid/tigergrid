import type { Commit, LineStats, Session } from './activity';
import type { Tool } from './days';
import type { Params } from './rules';

/** The numbers every line of the project tables shows. */
export interface Counts {
	sessions: number;
	prompts: number;
	tokens: number;
	commits: number;
	aiCommits: number;
	/** Commits linked to a session (made while it ran). */
	inSession: number;
	added: number;
	removed: number;
}

/** A session's part of the report window, with the commits made while it ran. */
export interface SessionRow {
	session: Session;
	prompts: number;
	tokens: number;
	/** Model → fresh tokens within the window. */
	models: Map<string, number>;
	commits: Commit[];
}

/** One line of a project's table: one of its repos, or a folder sessions ran in that isn't one. */
export interface ProjectRow extends Counts {
	path: string;
	/** The path relative to the project; `.` for the project's own folder. */
	name: string;
	isRepo: boolean;
	/** A folder the transcripts name that isn't on disk any more. */
	gone: boolean;
	branches: Set<string>;
	issues: Set<string>;
}

/**
 * How a project came about: a repo (with any repos nested in it), a folder that holds repos and
 * that sessions ran in, or a folder without git.
 */
export type ProjectKind = 'repo' | 'umbrella' | 'folder';

/** One project of the report: its folder, the repos and folders in it, and its sessions. */
export interface Project {
	/** Absolute path; empty for sessions that recorded no folder. */
	path: string;
	name: string;
	kind: ProjectKind;
	rows: ProjectRow[];
	/** Busiest first. */
	sessions: SessionRow[];
	totals: Counts;
	/** Model → fresh tokens. */
	models: Map<string, number>;
}

/** One model's use over the window. */
export interface ModelRow {
	model: string;
	tool: Tool;
	sessions: number;
	tokens: number;
}

/** The report window's sessions and commits, grouped into projects and linked to each other. */
export interface Report {
	since: string;
	until: string;
	/** Busiest first. */
	projects: Project[];
	/** Most tokens first. */
	models: ModelRow[];
	totals: Counts;
	/** Distinct issue references (a bare `#12` counts once per repo). */
	issues: number;
}

/** What buildReport needs from outside the records: kept apart so tests can supply their own. */
export interface ReportContext {
	/** The home directory: sessions run there never group the repos below it into one project. */
	home: string;
	/** Whether a folder is on disk; folders that aren't show as gone. */
	exists: (path: string) => boolean;
	/** Line counts per commit hash; commits without one count no lines. */
	lines: Map<string, LineStats>;
	/** The rule parameters in force; omitted means the defaults. */
	params?: Params;
}

/** What the report's header says about the scan, besides the records themselves. */
export interface ReportMeta {
	/** When the report was made. */
	generated: Date;
	version: string;
	/** The home directory, shown as `~` in paths. */
	home: string;
	claudeFiles: number;
	codexFiles: number;
	repos: number;
	withGit: boolean;
	claudeDirs: string[];
	codexDirs: string[];
	gitRoots: string[];
	/** The `--author` patterns given; undefined when the scan used `git config user.email`. */
	authors?: string[];
	/** The graph's SVG, relative to the report, and its alt text; omitted for no image. */
	image?: { file: string; alt: string };
	/** The rule parameters in force; omitted means the defaults. */
	params?: Params;
}
