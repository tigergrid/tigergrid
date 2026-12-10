import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Activity } from '../../types/activity';
import type { Days } from '../../types/days';
import { addTokens, emptyActivity, sessionDay, touchSession } from '../activity';
import { bumpProject, day, keyOfTimestamp, readJsonl } from '../days';
import { asArray, asNumber, asObject, asString } from '../json';
import { LISTS } from '../rules/dictionaries';
import { addTerms, addWrite } from '../terms';
import { dirList, isCopy } from './dirs';

export const CLAUDE_PROJECTS = join(homedir(), '.claude', 'projects');

const WRITE_TOOLS = new Set(LISTS.writeTools.items);

/**
 * The text a person typed in a prompt record: the message when it is a string, else its text
 * blocks joined.
 *
 * @returns the text; empty when there is none.
 * Called by: loadClaude.
 * Calls: asObject, asArray, asString.
 */
function promptText(record: Record<string, unknown>): string {
	const content = asObject(record.message).content;
	if (typeof content === 'string') return content;
	return asArray(content)
		.map((block) => asObject(block))
		.filter((block) => block.type === 'text')
		.map((block) => asString(block.text) ?? '')
		.join('\n');
}

/**
 * The files an assistant record's tool calls write: the path of each call to a write tool.
 *
 * Implements rule: session.writes
 *
 * @returns absolute paths, as the tool calls name them.
 * Called by: loadClaude.
 * Calls: asObject, asArray, asString.
 */
function writtenPaths(message: Record<string, unknown>): string[] {
	return asArray(message.content)
		.map((block) => asObject(block))
		.filter((block) => block.type === 'tool_use' && WRITE_TOOLS.has(asString(block.name) ?? ''))
		.map((block) => asObject(block.input))
		.map((input) => asString(input.file_path) ?? asString(input.notebook_path))
		.filter((path): path is string => Boolean(path));
}

/**
 * Decide whether a Claude Code transcript record is a prompt a human typed, as opposed to
 * a tool result, a slash-command echo (`<command-name>…`), a task notification, or an
 * injected meta/sidechain (sub-agent) message.
 *
 * Implements rule: prompt.human
 *
 * @returns true for genuine human prompts.
 * Called by: loadClaude, tests.
 * Calls: asObject, asString, asArray.
 */
export function isHumanPrompt(raw: unknown): boolean {
	const record = asObject(raw);
	if (record.type !== 'user' || record.isMeta === true || record.isSidechain === true) return false;
	const kind = asString(asObject(record.origin).kind);
	if (kind && kind !== 'human') return false;
	const content = asObject(record.message).content;
	if (typeof content === 'string') return !content.startsWith('<');
	const blockTypes = asArray(content).map((block) => asString(asObject(block).type));
	return blockTypes.includes('text') && !blockTypes.includes('tool_result');
}

/**
 * Aggregate every Claude Code transcript under `root`, one folder or several (default
 * `~/.claude/projects`), sub-agent files included, into `days`: prompts and per-project prompt
 * counts, distinct session ids, and fresh tokens (uncached input + cache writes + output, cache
 * reads excluded). Records before `since` are ignored. A transcript at the same path in more
 * than one folder is a copy and is read from the first only. Usage is deduplicated by message id,
 * because one API response is written as several lines that all repeat the same usage block.
 * Each session is also recorded whole in `activity` (folder, branches, first and last record,
 * per-day prompts and tokens per model, its title, the files it wrote and the words of its prompts);
 * sub-agent files carry their parent's session id, so they fold into it.
 *
 * Reads the record kinds and fields in src/contracts/claude.ts.
 *
 * Implements rule: session.identity, tokens.fresh, session.title
 *
 * @returns the number of transcript files scanned, copies not counted (0 if no folder exists);
 * mutates `days` and `activity`.
 * Called by: cli, tests.
 * Calls: dirList, isCopy, readJsonl, keyOfTimestamp, day, bumpProject, isHumanPrompt, touchSession,
 *        sessionDay, addTokens, writtenPaths, addWrite, promptText, addTerms, asObject, asString, asNumber.
 */
export async function loadClaude(
	days: Days,
	since: string,
	root: string | readonly string[] = CLAUDE_PROJECTS,
	activity: Activity = emptyActivity()
): Promise<number> {
	const seenMessages = new Set<string>();
	const seenFiles = new Set<string>();
	// Session id → its titles; title records carry no timestamp, so they are kept apart until the end.
	const titles = new Map<string, { ai?: string; custom?: string }>();
	let files = 0;
	for (const dir of dirList(root)) {
		if (!existsSync(dir)) continue;
		for await (const entry of glob('**/*.jsonl', { cwd: dir, withFileTypes: true })) {
			if (!entry.isFile()) continue;
			const path = join(entry.parentPath, entry.name);
			if (isCopy(seenFiles, dir, path)) continue;
			files++;
			for await (const raw of readJsonl(path)) {
				const record = asObject(raw);
				if (record.type === 'ai-title' || record.type === 'custom-title') {
					const id = asString(record.sessionId);
					if (!id) continue;
					const entry = titles.get(id) ?? {};
					if (record.type === 'ai-title') entry.ai = asString(record.aiTitle) ?? entry.ai;
					else entry.custom = asString(record.customTitle) ?? entry.custom;
					titles.set(id, entry);
					continue;
				}
				const key = keyOfTimestamp(asString(record.timestamp));
				if (!key || key < since) continue;
				const message = asObject(record.message);
				const sessionId = asString(record.sessionId);
				const timestamp = asString(record.timestamp) ?? '';
				const session = sessionId ? touchSession(activity, 'claude', sessionId, timestamp) : undefined;
				if (session) {
					session.folder ??= asString(record.cwd);
					const branch = asString(record.gitBranch);
					// HEAD is what Claude Code records outside a branch (detached, or no repo at all).
					if (branch && branch !== 'HEAD') session.branches.add(branch);
				}

				// Before the usage check below: each line of a split response carries its own tool calls.
				if (record.type === 'assistant' && session) {
					for (const path of writtenPaths(message)) addWrite(session.writes, path);
				}
				if (record.type === 'assistant' && message.usage) {
					const messageId = asString(message.id) ?? asString(record.requestId);
					if (messageId && seenMessages.has(messageId)) continue;
					if (messageId) seenMessages.add(messageId);
					const usage = asObject(message.usage);
					const tokens =
						asNumber(usage.input_tokens) + asNumber(usage.cache_creation_input_tokens) + asNumber(usage.output_tokens);
					const aggregate = day(days, key);
					aggregate.tokens.claude += tokens;
					if (sessionId) aggregate.sessions.claude.add(sessionId);
					if (session) addTokens(sessionDay(session, key), tokens, asString(message.model));
				} else if (isHumanPrompt(record)) {
					const aggregate = day(days, key);
					aggregate.prompts.claude++;
					if (sessionId) aggregate.sessions.claude.add(sessionId);
					bumpProject(aggregate, asString(record.cwd));
					if (session) {
						sessionDay(session, key).prompts++;
						addTerms(session.terms, promptText(record));
					}
				}
			}
		}
	}
	// A rename beats the generated title; within each, the last record wins.
	for (const [id, entry] of titles) {
		const session = activity.sessions.get(`claude:${id}`);
		if (session) session.title = entry.custom ?? entry.ai;
	}
	return files;
}
