import type { RecordContract, SourceContract } from '../../types/contracts';
import { asObject, asString } from '../json';

// What src/sources/codex.ts reads from Codex rollouts and its import ledger: the record kinds, the
// fields and what each means, the kinds deliberately skipped, and the versions it was checked
// against, each with a fixture. test/contracts.test.ts runs the parser and the checker over every
// fixture; `bun run contracts` checks the records on this machine.

/**
 * A Codex record's kind: its `type`, and for events and response items the payload's type too.
 *
 * @returns e.g. `turn_context`, `event_msg/token_count`, or `(no type)`.
 * Called by: contracts.check (checkSource), scripts/contracts.ts, tests.
 * Calls: asObject, asString.
 */
export function codexKind(record: unknown): string {
	const fields = asObject(record);
	const type = asString(fields.type) ?? '(no type)';
	if (type !== 'event_msg' && type !== 'response_item') return type;
	return `${type}/${asString(asObject(fields.payload).type) ?? '(no type)'}`;
}

/**
 * The Codex version a rollout's `session_meta` names, cut to major.minor.
 *
 * @returns e.g. `0.173`, or undefined for any other record.
 * Called by: contracts.check (checkSource).
 * Calls: asObject, asString.
 */
export const codexVersion = (record: unknown): string | undefined =>
	asString(asObject(asObject(record).payload).cli_version)
		?.split('.')
		.slice(0, 2)
		.join('.');

const TIMESTAMP = {
	path: 'timestamp',
	types: ['string'],
	required: true,
	meaning: 'ISO 8601 time of the record; its local day is the day it counts on.'
} as const;

/** The usage block of a `token_usage_record` or a `token_count` event, at `prefix`. */
const usage = (prefix: string) =>
	[
		{
			path: `${prefix}.input_tokens`,
			types: ['number'],
			required: true,
			meaning: 'Input tokens, cached ones included.'
		},
		{
			path: `${prefix}.cached_input_tokens`,
			types: ['number'],
			required: true,
			meaning: 'Input tokens read from the cache: subtracted, not fresh.'
		},
		{ path: `${prefix}.output_tokens`, types: ['number'], required: true, meaning: 'Output tokens.' }
	] as const;

/** The thread index: not a rollout, checked on its own (`session_index.jsonl`, one entry per line). */
export const CODEX_INDEX: RecordContract = {
	kind: 'thread index',
	use: 'Each thread’s name (rule session.title); the last entry for a thread wins.',
	fields: [
		{ path: 'id', types: ['string'], required: true, meaning: 'The thread id.' },
		{ path: 'thread_name', types: ['string'], required: true, meaning: 'The thread’s name.' }
	]
};

/** The import ledger: not a rollout record, checked on its own (`external_agent_session_imports.json`). */
export const CODEX_LEDGER: RecordContract = {
	kind: 'import ledger',
	use: 'Threads Codex copied from other agents: skipped, since their source already counts them.',
	fields: [
		{ path: 'records', types: ['array'], required: true, meaning: 'One entry per imported thread.' },
		{
			path: 'records[].imported_thread_id',
			types: ['string'],
			required: true,
			meaning: 'The Codex thread id of the copy.'
		}
	]
};

export const CODEX_CONTRACT: SourceContract = {
	source: 'codex',
	files:
		'`<home>/sessions/**` and `<home>/archived_sessions/**`, `*.jsonl` or `*.jsonl.zst` (a thread kept both ways is read plain); `<home>/external_agent_session_imports.json`; `<home>/session_index.jsonl`.',
	kindOf: '`type`, and `type/payload.type` for `event_msg` and `response_item`',
	records: [
		{
			kind: 'session_meta',
			use: 'The thread: its id, folder and whether it is a sub-agent. The first one describes the file; a sub-agent file’s second one is its parent’s.',
			fields: [
				TIMESTAMP,
				{ path: 'payload.id', types: ['string'], required: true, meaning: 'The thread id.' },
				{
					path: 'payload.session_id',
					types: ['string'],
					required: false,
					meaning: 'The session id, preferred over `payload.id` where present (0.143 on).'
				},
				{ path: 'payload.cwd', types: ['string'], required: true, meaning: 'The folder the thread started in.' },
				{
					path: 'payload.source',
					types: ['string', 'object'],
					required: true,
					meaning: 'Where it was started: a string (`vscode`, `cli`, …), or an object for a sub-agent.'
				},
				{
					path: 'payload.thread_source',
					types: ['string'],
					required: false,
					meaning:
						'`subagent` and `guardian_review` mark delegated threads: their tokens count, their turns aren’t prompts.'
				}
			]
		},
		{
			kind: 'turn_context',
			use: 'The folder and model of the turns that follow.',
			fields: [
				{ path: 'payload.cwd', types: ['string'], required: true, meaning: 'The folder, which may change mid-thread.' },
				{ path: 'payload.model', types: ['string'], required: true, meaning: 'The model the following turns use.' }
			]
		},
		{
			kind: 'event_msg/task_started',
			use: 'A prompt: a turn a person started, outside sub-agent threads (rule prompt.human).',
			fields: [TIMESTAMP]
		},
		{
			kind: 'event_msg/user_message',
			use: 'The text of a prompt, outside sub-agent threads: its words are counted, never kept.',
			fields: [
				TIMESTAMP,
				{ path: 'payload.message', types: ['string'], required: true, meaning: 'What the person typed.' }
			]
		},
		{
			kind: 'response_item/custom_tool_call',
			use: 'A tool call; the files an `apply_patch` patch adds, updates, deletes or moves to count as written (rule session.writes).',
			fields: [
				TIMESTAMP,
				{
					path: 'payload.input',
					types: ['string'],
					required: true,
					meaning:
						'The call’s input: a patch with `*** Add File:`, `*** Update File:`, `*** Delete File:` and `*** Move to:` headers, or code that passes one to `apply_patch`.'
				}
			]
		},
		{
			kind: 'token_usage_record',
			use: 'Fresh tokens per response, deduplicated by `response_id` (0.143 on; when present, `token_count` is ignored).',
			fields: [
				TIMESTAMP,
				{ path: 'payload.response_id', types: ['string'], required: true, meaning: 'The response, counted once.' },
				{ path: 'payload.usage', types: ['object'], required: true, meaning: 'The response’s token usage.' },
				...usage('payload.usage')
			]
		},
		{
			kind: 'event_msg/token_count',
			use: 'Fresh tokens in rollouts without `token_usage_record`, skipping repeats of the same running total.',
			fields: [
				TIMESTAMP,
				{
					path: 'payload.info',
					types: ['object', 'null'],
					required: true,
					meaning: 'The counts; `null` before the first response.'
				},
				{
					path: 'payload.info.total_token_usage.total_tokens',
					types: ['number'],
					required: true,
					meaning: 'The running total: an event repeating the last one is a duplicate.'
				},
				{
					path: 'payload.info.last_token_usage',
					types: ['object'],
					required: true,
					meaning: 'The usage of the latest response.'
				},
				...usage('payload.info.last_token_usage')
			]
		}
	],
	ignored: [
		'response_item/message',
		'response_item/reasoning',
		'response_item/function_call',
		'response_item/function_call_output',
		'response_item/custom_tool_call_output',
		'response_item/web_search_call',
		'response_item/tool_search_call',
		'response_item/tool_search_output',
		'response_item/additional_tools',
		'event_msg/agent_message',
		'event_msg/agent_reasoning',
		'event_msg/item_completed',
		'event_msg/task_complete',
		'event_msg/turn_aborted',
		'event_msg/patch_apply_end',
		'event_msg/web_search_end',
		'event_msg/thread_settings_applied',
		'event_msg/context_compacted',
		'world_state',
		'compacted',
		'retained_context'
	],
	formats: [
		{
			versions: 'hand-written',
			note: 'The counting rules, one line each (test/fixtures/README.md).',
			checked: '2026-12-08',
			fixture: 'test/fixtures/codex'
		},
		{
			versions: '0.130–0.141',
			note: 'Tokens only in `token_count` events; `info` is `null` before the first response.',
			checked: '2026-12-08',
			fixture: 'test/fixtures/contracts/codex-0.130'
		},
		{
			versions: '0.143–0.173',
			note: '`token_usage_record` per response next to `token_count`; `session_meta` carries `session_id`.',
			checked: '2026-12-08',
			fixture: 'test/fixtures/contracts/codex-0.173'
		}
	]
};
