import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import type { Days } from '../types/days';
import { fresh, loadCodex } from '../src/sources/codex';

const HOME = 'test/fixtures/codex';
const SINCE = '2026-09-01';

describe('fresh', () => {
	test('is uncached input plus output', () => {
		expect(fresh({ input_tokens: 1000, cached_input_tokens: 800, output_tokens: 50 })).toBe(250);
	});

	test('never goes negative and tolerates missing fields', () => {
		expect(fresh({ input_tokens: 10, cached_input_tokens: 50, output_tokens: 0 })).toBe(0);
		expect(fresh({ output_tokens: 7 })).toBe(7);
		expect(fresh(undefined)).toBe(0);
	});
});

describe('loadCodex on the fixtures', () => {
	const days: Days = new Map();
	let files = 0;
	beforeAll(async () => {
		files = await loadCodex(days, SINCE, HOME);
	});

	test('scans sessions/ and archived_sessions/, imported files included', () => {
		expect(files).toBe(4);
	});

	test('skips the thread Codex imported from Claude Code entirely', () => {
		// Its timestamps are all 2026-09-20 (the import time); nothing may land there.
		expect(days.has('2026-09-20')).toBe(false);
		expect([...days.keys()].sort()).toEqual(['2026-09-10', '2026-09-11', '2026-09-12']);
	});

	test("2026-09-10: one prompt; tokens from usage records, deduped, plus the sub-agent's", () => {
		const aggregate = days.get('2026-09-10')!;
		expect(aggregate.prompts.codex).toBe(1); // the sub-agent's task_started doesn't count
		// r1 (logged twice) 250 + r2 600 + sub-agent r9 300; the token_count event is ignored
		expect(aggregate.tokens.codex).toBe(1150);
	});

	test('2026-09-11: a turn on the next day lands on the next day', () => {
		const aggregate = days.get('2026-09-11')!;
		expect(aggregate.prompts.codex).toBe(1);
		expect(aggregate.tokens.codex).toBe(10);
	});

	test('2026-09-12: legacy rollout falls back to token_count and skips repeated totals', () => {
		const aggregate = days.get('2026-09-12')!;
		expect(aggregate.prompts.codex).toBe(1);
		expect(aggregate.tokens.codex).toBe(700 + 500);
	});

	test("sessions come from the file's own session_meta, never the parent's copy", () => {
		expect([...days.get('2026-09-10')!.sessions.codex]).toEqual(['codex-native-1']);
		expect([...days.get('2026-09-11')!.sessions.codex]).toEqual(['codex-native-1']);
		expect([...days.get('2026-09-12')!.sessions.codex]).toEqual(['codex-legacy-1']);
	});

	test("attributes prompts to the session's cwd", () => {
		expect(Object.fromEntries(days.get('2026-09-10')!.projects)).toEqual({ 'acme/api': 1 });
		expect(Object.fromEntries(days.get('2026-09-12')!.projects)).toEqual({ 'acme/web': 1 });
	});
});

describe('loadCodex edge cases', () => {
	test("returns 0 when the Codex home doesn't exist", async () => {
		const days: Days = new Map();
		expect(await loadCodex(days, SINCE, 'test/fixtures/does-not-exist')).toBe(0);
		expect(days.size).toBe(0);
	});
});

describe('loadCodex over several homes', () => {
	const scratch = mkdtempSync(join(tmpdir(), 'tigergrid-codex-'));
	afterAll(() => rmSync(scratch, { recursive: true, force: true }));

	test('reads a copy of a home once, and skips a home that is missing', async () => {
		const copy = join(scratch, 'copy');
		cpSync(HOME, copy, { recursive: true });
		const once: Days = new Map();
		const twice: Days = new Map();
		await loadCodex(once, SINCE, HOME);
		expect(await loadCodex(twice, SINCE, [HOME, copy, join(scratch, 'not-mounted')])).toBe(4);
		expect(twice).toEqual(once);
	});

	test("adds another home's own rollouts, skipping threads imported in any home", async () => {
		// `other` holds the native sessions under another path, and none of the import ledger.
		const other = join(scratch, 'other');
		cpSync(join(HOME, 'sessions'), join(other, 'sessions', 'moved'), { recursive: true });
		// The same rollouts with the ledger beside them: what `other` adds once HOME's ledger applies.
		const withLedger = join(scratch, 'with-ledger');
		cpSync(other, withLedger, { recursive: true });
		cpSync(join(HOME, 'external_agent_session_imports.json'), join(withLedger, 'external_agent_session_imports.json'));
		const prompts = (days: Days) => [...days.values()].reduce((sum, aggregate) => sum + aggregate.prompts.codex, 0);
		const alone: Days = new Map();
		const added: Days = new Map();
		const both: Days = new Map();
		await loadCodex(alone, SINCE, HOME);
		await loadCodex(added, SINCE, withLedger);
		expect(await loadCodex(both, SINCE, [other, HOME])).toBe(7);
		expect(prompts(both)).toBe(prompts(alone) + prompts(added));
	});
});

describe('loadCodex on compressed rollouts', () => {
	const scratch = mkdtempSync(join(tmpdir(), 'tigergrid-codex-zst-'));
	afterAll(() => rmSync(scratch, { recursive: true, force: true }));

	/**
	 * Copy the fixture home to `name` with every rollout also written as `.jsonl.zst`. With
	 * `keepPlain`, the plain file stays and the compressed one is a stale copy: its first line only.
	 */
	function compressedHome(name: string, keepPlain: boolean): string {
		const home = join(scratch, name);
		cpSync(HOME, home, { recursive: true });
		const rollouts = readdirSync(home, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.jsonl'));
		for (const rollout of rollouts) {
			const path = join(home, rollout);
			const text = readFileSync(path, 'utf8');
			writeFileSync(`${path}.zst`, zstdCompressSync(keepPlain ? `${text.split('\n')[0]}\n` : text));
			if (!keepPlain) rmSync(path);
		}
		return home;
	}

	test('reads .jsonl.zst rollouts like plain ones', async () => {
		const plain: Days = new Map();
		const compressed: Days = new Map();
		await loadCodex(plain, SINCE, HOME);
		expect(await loadCodex(compressed, SINCE, compressedHome('only-zst', false))).toBe(4);
		expect(compressed).toEqual(plain);
	});

	test('reads a rollout kept both plain and compressed once, from the plain file', async () => {
		const plain: Days = new Map();
		const both: Days = new Map();
		await loadCodex(plain, SINCE, HOME);
		expect(await loadCodex(both, SINCE, compressedHome('both', true))).toBe(4);
		expect(both).toEqual(plain);
	});
});
