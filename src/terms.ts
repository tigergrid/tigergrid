// Words counted from prompts and titles: the text evidence for naming products. Only counts are
// kept, never the text.

/** A word: a letter, then letters or digits, with `-` or `_` allowed inside (`flows-cloud`). */
const WORD = /[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*/g;

/** Shorter words carry no name: `a`, `is`, `UI`. */
const MIN_LENGTH = 3;

/**
 * The words of `text`, case kept, at least three characters long.
 *
 * @returns the words in order, repeats included.
 * Called by: addTerms, suggest (titles).
 * Calls: nothing.
 */
export const wordsOf = (text: string): string[] =>
	[...text.matchAll(WORD)].map((match) => match[0]).filter((word) => word.length >= MIN_LENGTH);

/**
 * Count the words of `text` into `counts`.
 *
 * @returns nothing; mutates `counts`.
 * Called by: loadClaude, loadCodex.
 * Calls: wordsOf.
 */
export function addTerms(counts: Map<string, number>, text: string): void {
	for (const word of wordsOf(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
}

/**
 * Add one to how often `path` was written.
 *
 * @returns nothing; mutates `writes`.
 * Called by: loadClaude, loadCodex.
 * Calls: nothing.
 */
export const addWrite = (writes: Map<string, number>, path: string): void => {
	writes.set(path, (writes.get(path) ?? 0) + 1);
};
