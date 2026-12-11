import { basename, dirname, join as joinPath, relative, sep } from 'node:path';
import type { Activity, Session } from '../types/activity';
import type { ConfiguredProduct } from '../types/config';
import type { Params } from '../types/rules';
import type { SuggestContext, SuggestedProduct, SuggestSort, Suggestion } from '../types/suggest';
import { inside } from './projects';
import { LISTS } from './rules/dictionaries';
import { DEFAULT_PARAMS } from './rules/params';
import { wordsOf } from './terms';

// `--suggest`: a first draft of the settings file's clients and products, from the evidence the
// loaders keep — the files sessions wrote, the folders they ran in, commits, titles and prompt
// words. Nothing here decides anything: it writes a draft with its evidence for a person to edit.

/** A title says more about a session than one prompt word does. */
const TITLE_WEIGHT = 3;

/** How many titles and distinctive words a product's evidence lists. */
const SHOWN = 8;

/** Leading folder-name parts that say nothing about the product: `OLD_steps` is `steps`. */
const STEM_SKIP = new Set(['old', 'new', 'tmp', 'temp', 'test', 'tests', 'legacy', 'private', 'copy', 'backup']);

const GENERIC = new Set(LISTS.genericNames.items);
const CONTAINER = new Set(LISTS.containerNames.items);

/** How deep below a container its unclaimed folders are listed: `Strategy_26/Notes`. */
const UNCLAIMED_DEPTH = 2;
const STOP = new Set(LISTS.stopWords.items);

/** What `--sort` takes, in the order they break ties after the chosen one. */
export const SUGGEST_SORTS: readonly SuggestSort[] = ['sessions', 'prompts', 'tokens', 'files', 'commits'];

/** A repo, or a folder that holds repos, with the sessions and commits that fell on it. */
interface Unit {
	path: string;
	/** Session → the share of its evidence that fell here (0–1). */
	sessions: Map<Session, number>;
	writes: number;
	/** Session → the files it wrote here, with how often. */
	written: Map<Session, Map<string, number>>;
	commits: number;
}

/** Units under one name: a product in the making. */
interface Group {
	stem: string;
	units: Unit[];
	name: string;
	named: string;
	merged: string[];
	/** The settings file's product this group is: it keeps its name and is never joined away. */
	configured?: ConfiguredProduct;
}

/**
 * The part of a folder name that names its product: lower case, the first part (split at `-`,
 * `_`, `.`) of three letters or more that isn't like `old` (`flows-cloud` is `flows`,
 * `ai-citations` is `citations`, `OLD_steps` is `steps`).
 *
 * @returns the stem; the whole name lower-cased when no part qualifies.
 * Called by: suggestProducts, tests.
 * Calls: nothing.
 */
export function stemOf(folder: string): string {
	const parts = folder.toLowerCase().split(/[-_.\s]+/);
	return parts.find((part) => part.length >= 3 && !STEM_SKIP.has(part)) ?? folder.toLowerCase();
}

/** A word compared without case or separators: `TigerGrid`, `tigergrid` and `tiger-grid` are one. */
const norm = (word: string): string => word.toLowerCase().replace(/[-_]/g, '');

/** How strongly a spelling looks like a name: CamelCase over Capitalised over lower case. */
const casing = (word: string): number => {
	if (/[A-Z]/.test(word.slice(1))) return 3;
	return /^[A-Z]/.test(word) ? 2 : 1;
};

/**
 * Add up a map's values.
 *
 * @returns the sum.
 * Called by: suggestProducts and its helpers.
 * Calls: nothing.
 */
const total = <K>(counts: Map<K, number>): number => [...counts.values()].reduce((sum, count) => sum + count, 0);

/**
 * A session's prompts or fresh tokens on its days in the window.
 *
 * @returns the sum.
 * Called by: suggestProducts.
 * Calls: nothing.
 */
const windowSum = (session: Session, since: string, until: string, field: 'prompts' | 'tokens'): number =>
	[...session.days].reduce((sum, [key, day]) => (key >= since && key <= until ? sum + day[field] : sum), 0);

/**
 * A group's sessions with their shares summed over its units.
 *
 * @returns session → the share of it that falls in the group.
 * Called by: suggestProducts and its helpers.
 * Calls: nothing.
 */
function sessionsOf(group: Group): Map<Session, number> {
	const sessions = new Map<Session, number>();
	for (const unit of group.units) {
		for (const [session, share] of unit.sessions) sessions.set(session, (sessions.get(session) ?? 0) + share);
	}
	return sessions;
}

/**
 * A group's words, weighted by each session's share: a prompt word once, a title word three times.
 *
 * @returns word (case kept) → weight.
 * Called by: suggestProducts, nameOf.
 * Calls: sessionsOf, wordsOf.
 */
function termsOf(group: Group): Map<string, number> {
	const terms = new Map<string, number>();
	const add = (word: string, weight: number) => terms.set(word, (terms.get(word) ?? 0) + weight);
	for (const [session, share] of sessionsOf(group)) {
		for (const [word, count] of session.terms) add(word, count * share);
		for (const word of wordsOf(session.title ?? '')) add(word, TITLE_WEIGHT * share);
	}
	return terms;
}

/**
 * The share of a group's sessions whose title or prompts use `word`, in any spelling.
 *
 * @returns 0–1; 0 for a group without sessions.
 * Called by: suggestProducts.
 * Calls: sessionsOf, wordsOf, norm.
 */
function presence(group: Group, word: string): number {
	const sessions = [...sessionsOf(group).keys()];
	if (!sessions.length) return 0;
	const wanted = norm(word);
	const uses = (session: Session) =>
		[...session.terms.keys(), ...wordsOf(session.title ?? '')].some((term) => norm(term) === wanted);
	return sessions.filter(uses).length / sessions.length;
}

/**
 * The names a group answers to, compared without spelling: a settings product's name and its
 * aliases, else the group's own name.
 *
 * @returns the spelling-free names.
 * Called by: suggestProducts.
 * Calls: norm.
 */
function namesOf(group: Group): string[] {
	if (!group.configured) return [norm(group.name)];
	return [group.configured.name, ...(group.configured.aliases ?? [])].map(norm);
}

/**
 * Name a group after its stem: the word its titles and prompts use most whose spelling-free form
 * is the stem or contains it (`TigerGrid` for `grid` only if used about as often), written the
 * way it is most often written, CamelCase first; else its busiest folder's name.
 *
 * @returns the name and where it came from.
 * Called by: suggestProducts.
 * Calls: termsOf, norm, casing, total, basename.
 */
function nameOf(group: Group): { name: string; named: string } {
	const stem = group.stem.replace(/[-_]/g, '');
	const forms = new Map<string, Map<string, number>>();
	for (const [word, weight] of termsOf(group)) {
		const key = norm(word);
		if (key !== stem && !(stem.length >= 3 && key.includes(stem))) continue;
		const spellings = forms.get(key) ?? new Map<string, number>();
		spellings.set(word, (spellings.get(word) ?? 0) + weight);
		forms.set(key, spellings);
	}
	const best = [...forms]
		.map(([key, spellings]) => ({ key, weight: total(spellings), spellings }))
		.filter(({ weight }) => weight >= 1)
		// A longer name holding the stem wins when it is used at least half as often as the stem.
		.sort((left, right) => right.weight * right.key.length ** 0.5 - left.weight * left.key.length ** 0.5)[0];
	if (best) {
		// A name is written as a name: CamelCase over Capitalised over lower case, then the most used.
		const spelling = [...best.spellings]
			.filter(([, weight]) => weight >= 1)
			.sort((left, right) => casing(right[0]) - casing(left[0]) || right[1] - left[1])[0]![0];
		return { name: spelling, named: `“${spelling}” in titles and prompts (weight ${best.weight.toFixed(0)})` };
	}
	// The folder named like the stem, else the shortest name: `flows` over `flows_private`.
	const folders = [...new Set(group.units.map((unit) => basename(unit.path)))];
	const folder =
		folders.find((name) => name.toLowerCase() === group.stem) ??
		folders.sort((left, right) => left.length - right.length)[0];
	return { name: folder ?? group.stem, named: 'its folder’s name' };
}

/**
 * Suggest clients and products from the window's evidence (rule suggest.product):
 * 1. A session's evidence falls on the repos it wrote files in, by share of its writes (a write
 *    outside any repo counts for the session's folder when it is inside it); one that wrote none
 *    counts for its folder: its innermost repo, else the folder itself when it holds repos or lies
 *    below a scan root (a workspace, even one that is gone). Each commit counts for its repo.
 * 2. The settings file's products (context.products) take the repos and folders below their paths,
 *    the deepest path winning, and those named like them or an alias. Of the rest, repos and folders
 *    whose names have the same stem form one group; a generic name (`org`, `docs`) groups only with
 *    its siblings.
 * 3. Each group is named after its stem (nameOf); a settings product keeps its name. A group named
 *    like a settings product or one of its aliases joins it. Settings products never join another
 *    group, are never minor, and their client, when given, wins.
 * 4. Groups with the same name join, unless the name is generic; a folder's group takes in the groups of the repos it holds
 *    when one name contains the other (`TigerGrid` holds `grid`); then a group joins a busier one
 *    when `suggestJoinPercent` of its sessions name it.
 * 5. A repo named like `org` or `docs` (containerNames) is a container (it takes part in no join): a file
 *    written in it counts for the group named by the shallowest folder on its path that is the
 *    group's name or stem or ends with it (`02.TigerFlows` → Flows). The rest stays with the
 *    container, whose entry lists the folders no product claimed.
 * 6. A group with fewer than `suggestMinSessions` sessions and `suggestMinCommits` commits, or a
 *    container, or a folder holding the repos of two or more other groups (an organisation), is
 *    listed as minor.
 *    A product's client is the first folder below the scan root that holds its repos, when they
 *    share one that isn't an archive; a container's name gets its client in front (`Acme org`).
 *
 * Implements rule: suggest.product
 *
 * @returns the draft, busiest product first.
 * Called by: cli (`--suggest`), tests.
 * Calls: inside, stemOf, nameOf, namesOf, termsOf, presence, sessionsOf, windowSum, total, norm, relative, dirname, basename.
 */
export function suggestProducts(
	activity: Activity,
	context: SuggestContext,
	params: Params = DEFAULT_PARAMS
): Suggestion {
	const { since, until, home } = context;
	const promptsOf = (session: Session) => windowSum(session, since, until, 'prompts');
	const tokensOf = (session: Session) => windowSum(session, since, until, 'tokens');
	const repos = [...activity.repos].sort((left, right) => right.length - left.length);
	const repoOf = (path: string) => repos.find((repo) => inside(path, repo));
	const holdsRepos = (folder: string) => repos.some((repo) => repo !== folder && inside(repo, folder));
	// A folder below a scan root is a workspace, even one that is no longer a repo or is gone.
	const inWorkspace = (folder: string) => activity.roots.some((root) => root !== folder && inside(folder, root));
	const tilde = (path: string) => (inside(path, home) ? `~/${relative(home, path)}` : path);

	// 1. Evidence onto repos and folders.
	const units = new Map<string, Unit>();
	const unitAt = (path: string) => {
		let unit = units.get(path);
		if (!unit) {
			unit = { path, sessions: new Map(), writes: 0, written: new Map(), commits: 0 };
			units.set(path, unit);
		}
		return unit;
	};
	for (const session of activity.sessions.values()) {
		if (![...session.days.keys()].some((key) => key >= since && key <= until)) continue;
		const folder = session.folder;
		const ownFolder = folder && folder !== home && inWorkspace(folder) ? folder : undefined;
		const byRepo = new Map<string, Map<string, number>>();
		for (const [path, count] of session.writes) {
			const repo = repoOf(path) ?? (ownFolder && inside(path, ownFolder) ? ownFolder : undefined);
			if (repo) byRepo.set(repo, (byRepo.get(repo) ?? new Map<string, number>()).set(path, count));
		}
		const written = [...byRepo.values()].reduce((sum, files) => sum + total(files), 0);
		if (written > 0) {
			for (const [repo, files] of byRepo) {
				const unit = unitAt(repo);
				unit.sessions.set(session, total(files) / written);
				unit.writes += total(files);
				unit.written.set(session, files);
			}
			continue;
		}
		if (!folder || folder === home || inside(home, folder)) continue;
		const place = repoOf(folder) ?? (holdsRepos(folder) || inWorkspace(folder) ? folder : undefined);
		if (place) unitAt(place).sessions.set(session, 1);
	}
	for (const commit of activity.commits) {
		if (commit.day >= since && commit.day <= until) unitAt(commit.repo).commits++;
	}

	// 2. Your products take what is theirs: anything below one of their paths (the deepest path
	// wins), else a repo or folder named like them or one of their aliases. One group per stem for
	// the rest; a generic name only with its siblings.
	const configured = (context.products ?? []).map((product): Group => ({
		stem: norm(product.name),
		units: [],
		name: product.name,
		named: 'your settings',
		merged: [],
		configured: product
	}));
	const claimOf = (path: string): Group | undefined => {
		const byPath = configured
			.flatMap((group) =>
				(group.configured?.paths ?? []).filter((folder) => inside(path, folder)).map((folder) => ({ group, folder }))
			)
			.sort((left, right) => right.folder.length - left.folder.length)[0];
		return byPath?.group ?? configured.find((group) => namesOf(group).includes(norm(basename(path))));
	};
	const byStem = new Map<string, Group>();
	for (const unit of units.values()) {
		const claimed = claimOf(unit.path);
		if (claimed) {
			claimed.units.push(unit);
			continue;
		}
		const stem = stemOf(basename(unit.path));
		const key = GENERIC.has(stem) || CONTAINER.has(stem) ? `${dirname(unit.path)}${sep}${stem}` : stem;
		const group = byStem.get(key) ?? { stem, units: [], name: '', named: '', merged: [] };
		group.units.push(unit);
		byStem.set(key, group);
	}
	let groups = [...configured, ...byStem.values()];
	// 3. Names; your products keep theirs.
	for (const group of groups) if (!group.configured) Object.assign(group, nameOf(group));

	// 4. Joins. Your products are never joined into another group.
	const commitsOf = (group: Group) => group.units.reduce((sum, unit) => sum + unit.commits, 0);
	const busyness = (group: Group) => sessionsOf(group).size * 10 + commitsOf(group);
	const join = (into: Group, from: Group, why: string) => {
		into.units.push(...from.units);
		into.merged.push(`${from.name} (${why})`, ...from.merged);
		groups = groups.filter((group) => group !== from);
	};
	// A group whose name or stem is one of your products' names or aliases is that product.
	for (const group of groups.filter((entry) => !entry.configured)) {
		const owner = configured.find((mine) =>
			namesOf(mine).some((name) => name === norm(group.name) || name === group.stem)
		);
		if (!owner) continue;
		join(owner, group, norm(group.name) === norm(owner.name) ? 'same name' : 'an alias in your settings');
	}
	for (const group of [...groups].sort((left, right) => busyness(right) - busyness(left))) {
		if (!groups.includes(group)) continue;
		if (GENERIC.has(norm(group.name))) continue;
		const same = groups.filter(
			(entry) => entry !== group && !entry.configured && norm(entry.name) === norm(group.name)
		);
		for (const other of same) join(group, other, 'same name');
	}
	// A container (step 5) joins nothing and nothing joins it.
	// The whole folder name must be listed: `knowledge-cards` is a product, `knowledge` a container.
	const isContainer = (group: Group) =>
		!group.configured &&
		group.units.length > 0 &&
		group.units.every((unit) => CONTAINER.has(basename(unit.path).toLowerCase()));
	for (const group of [...groups]) {
		if (!groups.includes(group) || isContainer(group)) continue;
		const held = groups.filter(
			(other) =>
				other !== group &&
				!other.configured &&
				!isContainer(other) &&
				other.units.every((unit) =>
					group.units.some((mine) => mine.path !== unit.path && inside(unit.path, mine.path))
				) &&
				(norm(group.name).includes(norm(other.name)) || norm(other.name).includes(norm(group.name)))
		);
		for (const other of held) {
			join(group, other, `its repos are in ${group.name}’s folder`);
			if (!group.configured && norm(other.name).length > norm(group.name).length) {
				Object.assign(group, { name: other.name });
			}
		}
		if (held.length && !group.configured) Object.assign(group, nameOf({ ...group, stem: norm(group.name) }));
	}
	// Your products are joined by sessions that use their name or an alias, however quiet they are.
	const joinShare = params.suggestJoinPercent / 100;
	const callNames = (group: Group) =>
		[group.name, ...(group.configured?.aliases ?? [])].filter((name) => norm(name).length >= 4);
	for (const group of [...groups].sort((left, right) => busyness(left) - busyness(right))) {
		if (!groups.includes(group) || group.configured || isContainer(group) || sessionsOf(group).size === 0) continue;
		const target = groups
			.filter(
				(other) =>
					other !== group && !isContainer(other) && (Boolean(other.configured) || busyness(other) > busyness(group))
			)
			.flatMap((other) => callNames(other).map((word) => ({ other, word, share: presence(group, word) })))
			.filter(({ share }) => share >= joinShare && share > presence(group, group.name))
			.sort((left, right) => right.share - left.share)[0];
		if (target) {
			join(target.other, group, `${Math.round(target.share * 100)}% of its sessions name “${target.word}”`);
		}
	}

	// 5. Containers: a file written in one counts for the product a folder on its path names.
	const containers = groups.filter(isContainer);
	const named = groups.filter(
		(group) => Boolean(group.configured) || (!isContainer(group) && !GENERIC.has(norm(group.name)))
	);
	/** The group a folder name names: it is the group's name, alias or stem, or ends with it (`02.TigerFlows` → Flows). */
	const groupNamedBy = (folder: string): Group | undefined => {
		const key = norm(folder);
		const names = (group: Group) => [...namesOf(group), group.stem.replace(/[-_]/g, '')];
		return named
			.filter((group) => names(group).some((name) => key === name || (name.length >= 4 && key.endsWith(name))))
			.sort((left, right) => norm(right.name).length - norm(left.name).length)[0];
	};
	/** Where a file in a container goes: the shallowest folder on its path that names a product. */
	const destination = (container: string, path: string): { folder: string; group: Group } | undefined => {
		const parts = relative(container, dirname(path)).split(sep).filter(Boolean);
		for (const [depth, part] of parts.entries()) {
			const group = groupNamedBy(part);
			if (group) return { folder: joinPath(container, ...parts.slice(0, depth + 1)), group };
		}
		return undefined;
	};
	// Container → folder (relative, cut to UNCLAIMED_DEPTH) → writes no product claimed.
	const unclaimed = new Map<Group, Map<string, number>>();
	for (const container of containers) {
		const left = new Map<string, number>();
		unclaimed.set(container, left);
		for (const unit of container.units) {
			for (const [session, files] of unit.written) {
				const share = unit.sessions.get(session) ?? 0;
				const all = total(files);
				for (const [path, count] of files) {
					const target = destination(unit.path, path);
					if (!target) {
						const folder = relative(unit.path, dirname(path)).split(sep).slice(0, UNCLAIMED_DEPTH).join('/') || '.';
						left.set(folder, (left.get(folder) ?? 0) + count);
						continue;
					}
					let place = target.group.units.find((entry) => entry.path === target.folder);
					if (!place) {
						place = { path: target.folder, sessions: new Map(), writes: 0, written: new Map(), commits: 0 };
						target.group.units.push(place);
					}
					const moved = (share * count) / all;
					place.sessions.set(session, (place.sessions.get(session) ?? 0) + moved);
					place.writes += count;
					place.written.set(session, (place.written.get(session) ?? new Map<string, number>()).set(path, count));
					unit.writes -= count;
					const rest = (unit.sessions.get(session) ?? 0) - moved;
					if (rest > 1e-9) unit.sessions.set(session, rest);
					else unit.sessions.delete(session);
				}
			}
		}
	}

	// Distinctive words: weight × log(groups with words / groups that use the word).
	const termMaps = new Map(groups.map((group) => [group, termsOf(group)]));
	const df = new Map<string, number>();
	for (const terms of termMaps.values()) {
		for (const key of new Set([...terms.keys()].map(norm))) df.set(key, (df.get(key) ?? 0) + 1);
	}
	const withTerms = [...termMaps.values()].filter((terms) => terms.size > 0).length;
	const distinctive = (terms: Map<string, number>): string[] => {
		const seen = new Set<string>();
		return [...terms]
			.filter(([word]) => word.length >= 4 && !STOP.has(word.toLowerCase()))
			.map(([word, weight]) => ({ word, score: weight * Math.log(withTerms / (df.get(norm(word)) ?? 1)) }))
			.filter(({ score }) => score > 0)
			.sort((left, right) => right.score - left.score)
			.filter(({ word }) => !seen.has(norm(word)) && Boolean(seen.add(norm(word))))
			.slice(0, SHOWN)
			.map(({ word }) => word);
	};

	// 6. Products, minor groups and clients.
	// The first folder below the scan root, unless the repo sits right in the root or it's an archive.
	const clientOf = (path: string): string | undefined => {
		const root = activity.roots.filter((dir) => inside(path, dir)).sort((left, right) => right.length - left.length)[0];
		if (!root) return undefined;
		const first = relative(root, path).split(sep)[0];
		return first && first !== relative(root, path) && !/archive/i.test(first) ? first : undefined;
	};
	const clientsOf = (group: Group) =>
		new Set(group.units.map((unit) => clientOf(unit.path)).filter((name): name is string => Boolean(name)));
	// A folder that holds the repos of two or more other groups is an organisation, not a product.
	const holdsProducts = (group: Group) =>
		group.units.every(
			(unit) =>
				groups.filter((other) => other !== group && other.units.some((theirs) => inside(theirs.path, unit.path)))
					.length >= 2
		);
	const products: SuggestedProduct[] = [];
	const minor: Suggestion['minor'] = [];
	for (const group of groups) {
		const sessions = sessionsOf(group);
		const commits = commitsOf(group);
		const folders = [...(group.configured?.paths ?? []), ...group.units.map((unit) => unit.path)];
		const paths = [...new Set(folders.map((folder) => `${tilde(folder)}/**`))].sort();
		if (isContainer(group)) {
			const why = 'a container: files in its product folders count for those products; the rest stays with the client';
			const client = clientOf(group.units[0]?.path ?? '');
			const left = [...(unclaimed.get(group) ?? new Map<string, number>())]
				.sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
				.slice(0, SHOWN)
				.map(([folder, writes]) => ({ folder, writes }));
			minor.push({
				name: client ? `${client} ${group.name}` : group.name,
				paths,
				sessions: sessions.size,
				commits,
				why,
				...(left.length ? { unclaimed: left } : {})
			});
			continue;
		}
		// Your products are products, however little evidence they have.
		if (!group.configured && holdsProducts(group)) {
			minor.push({ name: group.name, paths, sessions: sessions.size, commits, why: 'holds several products' });
			continue;
		}
		const little = sessions.size < params.suggestMinSessions && commits < params.suggestMinCommits;
		if (!group.configured && little) {
			minor.push({ name: group.name, paths, sessions: sessions.size, commits, why: 'too little evidence' });
			continue;
		}
		const terms = termMaps.get(group) ?? new Map<string, number>();
		const titles = [
			...new Set(
				[...sessions.keys()]
					.sort((left, right) => promptsOf(right) - promptsOf(left))
					.map((session) => session.title)
					.filter((title): title is string => Boolean(title))
			)
		].slice(0, SHOWN);
		const clients = clientsOf(group);
		const client = group.configured?.client ?? (clients.size === 1 ? [...clients][0] : undefined);
		// `org` alone names nothing: `Lemontiger org`. Your products' names stay as you wrote them.
		const name = !group.configured && GENERIC.has(norm(group.name)) && client ? `${client} ${group.name}` : group.name;
		const aliases = [
			...new Set([
				...(group.configured?.aliases ?? []),
				...group.units.map((unit) => basename(unit.path)),
				...[...terms.keys()].filter((word) => norm(word) === norm(group.name) && (terms.get(word) ?? 0) >= 2)
			])
		].filter((alias) => alias !== name);
		products.push({
			name,
			...(client ? { client } : {}),
			aliases,
			paths,
			evidence: {
				sessions: sessions.size,
				prompts: Math.round([...sessions].reduce((sum, [session, share]) => sum + promptsOf(session) * share, 0)),
				tokens: Math.round([...sessions].reduce((sum, [session, share]) => sum + tokensOf(session) * share, 0)),
				writes: group.units.reduce((sum, unit) => sum + unit.writes, 0),
				commits,
				repos: group.units
					.map((unit) => ({
						path: tilde(unit.path),
						sessions: unit.sessions.size,
						writes: unit.writes,
						commits: unit.commits
					}))
					.sort((left, right) => right.sessions - left.sessions || right.commits - left.commits),
				titles,
				terms: distinctive(terms),
				named: group.named,
				merged: group.merged
			}
		});
	}
	// The chosen count first, then the others in SUGGEST_SORTS order. Minor groups have only sessions
	// and commits, so they sort by commits when asked and by sessions otherwise.
	const sort = context.sort ?? 'sessions';
	const keys = [sort, ...SUGGEST_SORTS.filter((key) => key !== sort)];
	const countOf = (evidence: SuggestedProduct['evidence'], key: SuggestSort) =>
		key === 'files' ? evidence.writes : evidence[key];
	products.sort((left, right) => {
		for (const key of keys) {
			const difference = countOf(right.evidence, key) - countOf(left.evidence, key);
			if (difference) return difference;
		}
		return left.name.localeCompare(right.name);
	});
	minor.sort((left, right) =>
		sort === 'commits'
			? right.commits - left.commits || right.sessions - left.sessions
			: right.sessions - left.sessions || right.commits - left.commits
	);
	const clientNames = new Set(
		products.map((product) => product.client).filter((name): name is string => Boolean(name))
	);
	return {
		note: 'A draft by tigergrid --suggest, guessed from your repos, titles and prompts: edit the names, paths and clients, and copy the products you keep into the settings file\'s "products". Products already there keep their names and clients. "evidence" and "minor" are for reading only.',
		since,
		until,
		sort,
		clients: [...clientNames].sort().map((name) => ({ name })),
		products,
		minor
	};
}
