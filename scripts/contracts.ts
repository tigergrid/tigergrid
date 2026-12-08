#!/usr/bin/env bun
// Check this machine's Claude Code transcripts and Codex rollouts against src/contracts: the kinds
// read, kinds the contract doesn't know yet (a new release; not a failure), and read records with
// a missing field or a wrong type (a failure: the parser may now miscount). Folders come from
// --claude-dir / --codex-dir, else the config file, else the defaults.
//
//   bun run contracts [--claude-dir <dir>]... [--codex-dir <dir>]...
import { parseArgs } from 'node:util';
import type { Drift } from '../types/contracts';
import { defaultConfigPath, expandPath, loadConfig } from '../src/config';
import { checkSource } from '../src/contracts/check';
import { CLAUDE_CONTRACT } from '../src/contracts/claude';
import { CODEX_CONTRACT } from '../src/contracts/codex';
import { CLAUDE_PROJECTS } from '../src/sources/claude';
import { CODEX_HOME } from '../src/sources/codex';

const { values: args } = parseArgs({
	options: {
		'claude-dir': { type: 'string', multiple: true },
		'codex-dir': { type: 'string', multiple: true }
	}
});

/**
 * A count map as `key n` lines, largest first.
 *
 * @returns indented lines; `none` for an empty map.
 * Called by: report.
 * Calls: nothing.
 */
function lines(counts: Map<string, number>): string {
	if (!counts.size) return '    none';
	return [...counts]
		.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
		.map(([key, count]) => `    ${String(count).padStart(7)}  ${key}`)
		.join('\n');
}

/**
 * Print what one source's check found, with the versions its contract was checked against.
 *
 * @returns nothing; writes to stdout.
 * Called by: module top level.
 * Calls: lines.
 */
function report(name: string, checked: string[], files: number, drift: Drift) {
	console.log(`\n${name}: ${files} files, ${drift.records} records`);
	console.log(`  contract checked against: ${checked.join('; ')}`);
	console.log(`  files per version:\n${lines(drift.versions)}`);
	console.log(`  records read:\n${lines(drift.read)}`);
	console.log(`  unknown kinds (new; add to the contract as read or ignored):\n${lines(drift.unknown)}`);
	console.log(`  problems (read records that don't fit):\n${lines(drift.problems)}`);
}

const config = loadConfig(defaultConfigPath(), false);
const fromFlag = (path: string) => expandPath(path, process.cwd());
const claudeDirs = args['claude-dir']?.map(fromFlag) ?? config.claudeDir ?? [CLAUDE_PROJECTS];
const codexDirs = args['codex-dir']?.map(fromFlag) ?? config.codexDir ?? [CODEX_HOME];

const claude = await checkSource('claude', claudeDirs);
const codex = await checkSource('codex', codexDirs);
const versionsOf = (formats: typeof CLAUDE_CONTRACT.formats) =>
	formats
		.filter((format) => format.versions !== 'hand-written')
		.map((format) => `${format.versions} (${format.checked})`);
report('Claude Code', versionsOf(CLAUDE_CONTRACT.formats), claude.files, claude.drift);
report('Codex', versionsOf(CODEX_CONTRACT.formats), codex.files, codex.drift);
if (claude.drift.problems.size || codex.drift.problems.size) process.exit(1);
