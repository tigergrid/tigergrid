#!/usr/bin/env bun
// Write reference.json: the rules, their parameters and word lists, and the source contracts,
// for the docs site (src/reference.ts). A release attaches it next to the binaries.
//
//   bun run reference [file]    default out/reference.json
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { buildReference } from '../src/reference';
import pkg from '../package.json';

const file = resolve(process.argv[2] ?? 'out/reference.json');
// CI names the commit; locally, ask git, and say `dev` outside a checkout.
const head = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD']);
const commit = process.env.TIGERGRID_COMMIT ?? (head.exitCode === 0 ? head.stdout.toString().trim() : 'dev');

await mkdir(dirname(file), { recursive: true });
await writeFile(file, `${JSON.stringify(buildReference(pkg.version, commit), null, '\t')}\n`);
console.log(`wrote ${file} (tigergrid ${pkg.version}, ${commit})`);
