import type { SourceContract } from '../../types/contracts';
import { asObject, asString } from '../json';

// What src/sources/claude.ts reads from Claude Code transcripts: the record kinds, the fields and
// what each means, the kinds deliberately skipped, and the versions it was checked against, each
// with a fixture. test/contracts.test.ts runs the parser and the checker over every fixture;
// `bun run contracts` checks the records on this machine.

/**
 * A Claude Code record's kind: its `type`.
 *
 * @returns the kind, or `(no type)`.
 * Called by: contracts.check (checkSource), scripts/contracts.ts, tests.
 * Calls: asObject, asString.
 */
export const claudeKind = (record: unknown): string => asString(asObject(record).type) ?? '(no type)';

/**
 * The Claude Code version that wrote a record, cut to major.minor.
 *
 * @returns e.g. `2.1`, or undefined when the record names none.
 * Called by: contracts.check (checkSource).
 * Calls: asObject, asString.
 */
export const claudeVersion = (record: unknown): string | undefined =>
	asString(asObject(record).version)?.split('.').slice(0, 2).join('.');

/** Fields every user and assistant record carries. */
const COMMON = [
	{ path: 'type', types: ['string'], required: true, meaning: 'The record kind.' },
	{
		path: 'timestamp',
		types: ['string'],
		required: true,
		meaning: 'ISO 8601 time of the record; its local day is the day it counts on.'
	},
	{
		path: 'sessionId',
		types: ['string'],
		required: true,
		meaning: 'The session (thread) id; a sub-agent’s records carry their parent’s.'
	},
	{ path: 'cwd', types: ['string'], required: true, meaning: 'The folder the session ran in; the first one wins.' },
	{
		path: 'gitBranch',
		types: ['string'],
		required: false,
		meaning: 'The branch checked out; `HEAD` means none (detached, or no repo).'
	},
	{
		path: 'isSidechain',
		types: ['boolean'],
		required: false,
		meaning: 'True in a sub-agent’s records: their prompts are delegated work, their tokens count.'
	}
] as const;

export const CLAUDE_CONTRACT: SourceContract = {
	source: 'claude',
	files:
		'`<projects dir>/**/*.jsonl`; sub-agents in `<session>/subagents/agent-*.jsonl`. One JSON record per line; a partial last line is skipped.',
	kindOf: '`type`',
	records: [
		{
			kind: 'user',
			use: 'A prompt when a person typed it (rule prompt.human); otherwise only its time and folder count.',
			fields: [
				...COMMON,
				{
					path: 'isMeta',
					types: ['boolean'],
					required: false,
					meaning: 'True for a message Claude Code injected: not a prompt.'
				},
				{
					path: 'origin.kind',
					types: ['string'],
					required: false,
					meaning:
						'Who sent it: `human` or absent for a person; `task-notification` and other values are not prompts. A sub-agent’s first message may say `human` with `isMeta` set.'
				},
				{
					path: 'message.content',
					types: ['string', 'array'],
					required: true,
					meaning: 'Text, or content blocks. Text starting with `<` is a slash-command echo or injected markup.'
				},
				{
					path: 'message.content[].type',
					types: ['string'],
					required: true,
					meaning: 'A block’s kind: `text` makes a prompt, unless a `tool_result` block comes with it.'
				},
				{
					path: 'message.content[].text',
					types: ['string'],
					required: false,
					meaning: 'A text block’s text: a prompt’s words are counted, never kept.'
				}
			]
		},
		{
			kind: 'assistant',
			use: 'Fresh tokens and the model, counted once per response (rule tokens.fresh).',
			fields: [
				...COMMON,
				{
					path: 'message.id',
					types: ['string'],
					required: true,
					meaning: 'The API response id: one response is written as several lines, counted once.'
				},
				{
					path: 'requestId',
					types: ['string'],
					required: false,
					meaning: 'The API request id, the fallback when a line has no `message.id`.'
				},
				{
					path: 'message.model',
					types: ['string'],
					required: false,
					meaning: 'The model; `<synthetic>` (messages Claude Code writes itself) and absent count under no model.'
				},
				{ path: 'message.usage', types: ['object'], required: true, meaning: 'The response’s token usage.' },
				{ path: 'message.usage.input_tokens', types: ['number'], required: true, meaning: 'Uncached input tokens.' },
				{
					path: 'message.usage.cache_creation_input_tokens',
					types: ['number'],
					required: true,
					meaning: 'Input tokens written to the cache: fresh, so counted.'
				},
				{ path: 'message.usage.output_tokens', types: ['number'], required: true, meaning: 'Output tokens.' },
				{
					path: 'message.content',
					types: ['array'],
					required: false,
					meaning: 'The response’s blocks; each line of a split response carries its own.'
				},
				{
					path: 'message.content[].type',
					types: ['string'],
					required: true,
					meaning: 'A block’s kind: `tool_use` blocks are tool calls.'
				},
				{
					path: 'message.content[].name',
					types: ['string'],
					required: false,
					meaning: 'The tool a `tool_use` block calls; a write tool’s path counts as written (rule session.writes).'
				},
				{
					path: 'message.content[].input.file_path',
					types: ['string'],
					required: false,
					meaning: 'The absolute path an `Edit`, `MultiEdit` or `Write` call writes.'
				},
				{
					path: 'message.content[].input.notebook_path',
					types: ['string'],
					required: false,
					meaning: 'The absolute path a `NotebookEdit` call writes.'
				}
			]
		},
		{
			kind: 'ai-title',
			use: 'The title Claude Code generated for the session (rule session.title). No timestamp: it applies to the session whenever that ran.',
			fields: [
				{ path: 'sessionId', types: ['string'], required: true, meaning: 'The session it names.' },
				{ path: 'aiTitle', types: ['string'], required: true, meaning: 'The title; the last one wins.' }
			]
		},
		{
			kind: 'custom-title',
			use: 'The title a person gave the session by renaming it: beats the generated one (rule session.title).',
			fields: [
				{ path: 'sessionId', types: ['string'], required: true, meaning: 'The session it names.' },
				{ path: 'customTitle', types: ['string'], required: true, meaning: 'The title; the last one wins.' }
			]
		}
	],
	ignored: [
		'attachment',
		'system',
		'summary',
		'last-prompt',
		'agent-name',
		'queue-operation',
		'mode',
		'permission-mode',
		'api-request',
		'api-request-blob',
		'api-request-shape',
		'atis-latch',
		'data-flow-records',
		'relocated',
		'file-history-snapshot',
		'file-history-delta',
		'bridge-session',
		'tools-used',
		'pr-link',
		'cost-state',
		'derived-from'
	],
	formats: [
		{
			versions: 'hand-written',
			note: 'The counting rules, one line each (test/fixtures/README.md).',
			checked: '2026-12-08',
			fixture: 'test/fixtures/claude'
		},
		{
			versions: '2.1.170–2.1.330',
			note: 'Real record shapes with every field present, values redacted; `origin` on prompts, `isSidechain` on every line.',
			checked: '2026-12-08',
			fixture: 'test/fixtures/contracts/claude-2.1'
		}
	]
};
