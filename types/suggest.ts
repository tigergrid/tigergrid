import type { ConfiguredProduct } from './config';
import type { Params } from './rules';

/** What “busiest first” means in the draft: the count products are sorted by (`--sort`). */
export type SuggestSort = 'sessions' | 'prompts' | 'tokens' | 'files' | 'commits';

/** What `--suggest` needs besides the activity: the window and the folders that never group. */
export interface SuggestContext {
	since: string;
	until: string;
	/** The home directory: shown as `~`, and never a product's folder. */
	home: string;
	/** What products are sorted by; sessions when not given. */
	sort?: SuggestSort;
	/** The settings file's products: kept as they are, and given what matches them. */
	products?: ConfiguredProduct[];
}

/** Why a product was suggested: the numbers and words behind it. */
export interface ProductEvidence {
	/** Sessions that wrote in its repos or ran in them. */
	sessions: number;
	prompts: number;
	/** Fresh tokens of its sessions, as in the report; like prompts, by each session's share. */
	tokens: number;
	/** Files its sessions wrote, counted per write. */
	writes: number;
	commits: number;
	/** Per repo or folder (`~`-relative): sessions, writes and commits. */
	repos: { path: string; sessions: number; writes: number; commits: number }[];
	/** Titles of its busiest sessions. */
	titles: string[];
	/** Its most distinctive words in titles and prompts, against the other products. */
	terms: string[];
	/** Where its name came from. */
	named: string;
	/** Smaller products folded into this one, and the word that joined them. */
	merged: string[];
}

/** One suggested product, shaped like a `products` entry of the settings file plus its evidence. */
export interface SuggestedProduct {
	name: string;
	/** The settings file's client for it; else the first folder below the git root its repos share. */
	client?: string;
	/** Other names it goes by: repo names and spellings seen in titles and prompts. */
	aliases: string[];
	/** Path globs, `~`-relative: one per repo or folder. */
	paths: string[];
	evidence: ProductEvidence;
}

/** The draft `--suggest` writes. */
export interface Suggestion {
	/** What wrote it, for the reader. */
	note: string;
	since: string;
	until: string;
	/** What products and minor groups are sorted by, busiest first; the other counts break ties. */
	sort: SuggestSort;
	/** The suggested clients: each distinct `client` of the products. */
	clients: { name: string }[];
	products: SuggestedProduct[];
	/** Groups not suggested as products, and why: too little evidence, or a folder holding several products. */
	minor: {
		name: string;
		paths: string[];
		sessions: number;
		commits: number;
		why: string;
		/** A container's folders whose written files no product claimed, with how many writes: candidates to name. */
		unclaimed?: { folder: string; writes: number }[];
	}[];
}

/** What the suggestion report says about its own making. */
export interface SuggestMeta {
	generated: Date;
	version: string;
	/** The parameter values in force. */
	params: Params;
}
