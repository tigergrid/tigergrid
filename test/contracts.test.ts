import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Days } from '../types/days';
import type { SourceContract } from '../types/contracts';
import { emptyActivity } from '../src/activity';
import { checkRecord, checkSource, isIgnored } from '../src/contracts/check';
import { CLAUDE_CONTRACT, claudeKind } from '../src/contracts/claude';
import { CODEX_CONTRACT, CODEX_INDEX, CODEX_LEDGER, codexKind } from '../src/contracts/codex';
import { GIT_LOG, GIT_SHORTSTAT } from '../src/contracts/git';
import { loadClaude } from '../src/sources/claude';
import { loadCodex } from '../src/sources/codex';

// The contracts stay true: every fixture fits its contract, the parser reads every format's
// fixture to the expected numbers, and every field a contract lists is one its parser names.

const SINCE = '2026-01-01';
const CONTRACTS: [SourceContract, string][] = [
	[CLAUDE_CONTRACT, 'src/sources/claude.ts'],
	[CODEX_CONTRACT, 'src/sources/codex.ts']
];

/** Prompts and tokens over every day of `days`, for one tool. */
function totals(days: Days, tool: 'claude' | 'codex'): { prompts: number; tokens: number } {
	let prompts = 0;
	let tokens = 0;
	for (const day of days.values()) {
		prompts += day.prompts[tool];
		tokens += day.tokens[tool];
	}
	return { prompts, tokens };
}

describe('every fixture fits its contract', () => {
	for (const [contract] of CONTRACTS) {
		for (const format of contract.formats) {
			test(`${contract.source} ${format.versions}: ${format.fixture}`, async () => {
				const { drift, files } = await checkSource(contract.source, format.fixture);
				expect(files).toBeGreaterThan(0);
				expect([...drift.problems]).toEqual([]);
				expect([...drift.unknown]).toEqual([]);
				if (format.versions === 'hand-written') return;
				// A versioned fixture is written by a version in its range.
				for (const version of drift.versions.keys()) expect(format.versions).toContain(version);
			});
		}
	}
});

describe('the parsers read each format', () => {
	test('Claude Code 2.1: prompts, a split response counted once, sub-agent tokens, the model', async () => {
		const days: Days = new Map();
		const activity = emptyActivity();
		await loadClaude(days, SINCE, 'test/fixtures/contracts/claude-2.1', activity);
		// 1302 (2 + 1000 + 300, once) + 110 + 452 from the sub-agent.
		expect(totals(days, 'claude')).toEqual({ prompts: 2, tokens: 1864 });
		const session = activity.sessions.get('claude:claude21-main');
		expect(session?.folder).toBe('/Users/dev/acme/api');
		expect([...(session?.branches ?? [])]).toEqual(['main']);
		const models = [...(session?.days.values() ?? [])].flatMap((entry) => [...entry.models.keys()]);
		expect(models.sort()).toEqual(['claude-haiku-5-5', 'claude-opus-5-5']);
	});

	test('Claude Code 2.1: the rename beats the AI title; written files; prompt words only', async () => {
		const activity = emptyActivity();
		await loadClaude(new Map(), SINCE, 'test/fixtures/contracts/claude-2.1', activity);
		const session = activity.sessions.get('claude:claude21-main');
		expect(session?.title).toBe('Rate limiting');
		expect([...(session?.writes ?? [])]).toEqual([['/Users/dev/acme/api/src/orders.ts', 1]]);
		expect(session?.terms.get('PROMPT')).toBe(2);
		expect(session?.terms.get('orders')).toBe(1);
		// Tool results, meta messages and task notifications are not prompts.
		expect(session?.terms.has('NOT')).toBe(false);
	});

	test('Codex 0.130: tokens from token_count, a null info and a repeated total skipped', async () => {
		const days: Days = new Map();
		await loadCodex(days, SINCE, 'test/fixtures/contracts/codex-0.130');
		expect(totals(days, 'codex')).toEqual({ prompts: 1, tokens: 13573 - 9984 + 84 });
	});

	test('Codex 0.173: token_usage_record by response, token_count ignored, session_id and model', async () => {
		const days: Days = new Map();
		const activity = emptyActivity();
		await loadCodex(days, SINCE, 'test/fixtures/contracts/codex-0.173', activity);
		expect(totals(days, 'codex')).toEqual({ prompts: 1, tokens: 13573 - 9984 + 84 + (2000 - 1500 + 100) });
		const session = activity.sessions.get('codex:codex173-1');
		const models = [...(session?.days.values() ?? [])].flatMap((entry) => [...entry.models.keys()]);
		expect(models).toEqual(['gpt-5.6-terra']);
	});

	test('Codex 0.173: the last thread name, patched files with relative paths resolved, prompt words', async () => {
		const activity = emptyActivity();
		await loadCodex(new Map(), SINCE, 'test/fixtures/contracts/codex-0.173', activity);
		const session = activity.sessions.get('codex:codex173-1');
		expect(session?.title).toBe('Orders endpoint');
		expect([...(session?.writes.keys() ?? [])]).toEqual([
			'/Users/dev/acme/api/src/orders.ts',
			'/Users/dev/acme/api/src/limits.ts'
		]);
		expect(session?.terms.get('AcmeApi')).toBe(1);
	});
});

describe('contracts and parsers agree', () => {
	for (const [contract, parser] of CONTRACTS) {
		const code = readFileSync(parser, 'utf8');
		const records = contract.source === 'codex' ? [...contract.records, CODEX_LEDGER, CODEX_INDEX] : contract.records;

		test(`every field ${contract.source}'s contract lists is named in ${parser}`, () => {
			const fields = records.flatMap((record) => record.fields.map((field) => field.path));
			const unnamed = fields.filter((path) => {
				const name = (path.split('.').at(-1) ?? '').replace('[]', '');
				return !new RegExp(`\\b${name}\\b`).test(code);
			});
			expect(unnamed).toEqual([]);
		});

		test(`every kind ${contract.source}'s contract reads is named in ${parser}`, () => {
			const unnamed = contract.records
				.map((record) => record.kind.split('/').at(-1) ?? '')
				.filter((kind) => !code.includes(`'${kind}'`));
			expect(unnamed).toEqual([]);
		});

		test(`${contract.source}: no kind is both read and ignored`, () => {
			expect(contract.records.filter((record) => isIgnored(contract, record.kind))).toEqual([]);
		});
	}
});

describe('checkRecord', () => {
	const assistant = CLAUDE_CONTRACT.records.find((record) => record.kind === 'assistant');
	const tokenCount = CODEX_CONTRACT.records.find((record) => record.kind === 'event_msg/token_count');
	if (!assistant || !tokenCount) throw new Error('contract kind missing');
	const good = {
		type: 'assistant',
		timestamp: '2026-11-10T09:00:00Z',
		sessionId: 's1',
		cwd: '/x',
		message: { id: 'm1', usage: { input_tokens: 1, cache_creation_input_tokens: 0, output_tokens: 1 } }
	};

	test('a record that fits has no problems; optional fields may be absent', () => {
		expect(checkRecord(assistant, good)).toEqual([]);
	});

	test('names a missing required field and a field of the wrong type', () => {
		const bad = { ...good, sessionId: 7, message: { usage: { input_tokens: '1', output_tokens: 1 } } };
		expect(checkRecord(assistant, bad).sort()).toEqual([
			'assistant: message.id missing',
			'assistant: message.usage.cache_creation_input_tokens missing',
			'assistant: message.usage.input_tokens is string, expected number',
			'assistant: sessionId is number, expected string'
		]);
	});

	test('a field under a null parent is not missing; the parent says whether null is allowed', () => {
		const empty = { type: 'event_msg', timestamp: 't', payload: { type: 'token_count', info: null } };
		expect(checkRecord(tokenCount, empty)).toEqual([]);
	});

	test('steps into every array item', () => {
		expect(checkRecord(CODEX_LEDGER, { records: [{ imported_thread_id: 'a' }, {}] })).toEqual([
			'import ledger: records[].imported_thread_id missing'
		]);
	});
});

describe('kinds', () => {
	test('Claude by type; Codex events and response items by payload type too', () => {
		expect(claudeKind({ type: 'assistant' })).toBe('assistant');
		expect(claudeKind({})).toBe('(no type)');
		expect(codexKind({ type: 'turn_context' })).toBe('turn_context');
		expect(codexKind({ type: 'event_msg', payload: { type: 'task_started' } })).toBe('event_msg/task_started');
	});

	test('a prefix/* entry ignores every kind under it', () => {
		expect(isIgnored(CODEX_CONTRACT, 'response_item/reasoning')).toBe(true);
		expect(isIgnored(CODEX_CONTRACT, 'event_msg/brand_new')).toBe(false);
	});
});

describe('git', () => {
	test('each format prints exactly the fields its contract lists, in order', () => {
		for (const command of [GIT_LOG, GIT_SHORTSTAT]) {
			// %x1f and %x1e are separators, not fields.
			const placeholders = [...command.format.replace(/%x[0-9a-f]{2}/g, '').matchAll(/%[A-Za-z]+/g)].map(
				(match) => match[0]
			);
			expect(placeholders).toEqual(command.fields.map((field) => field.placeholder));
		}
	});
});
