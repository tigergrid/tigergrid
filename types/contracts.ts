/** The JSON type of a value, as a contract names it. */
export type FieldType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

/** One field the parser reads, from the record's root. */
export interface FieldContract {
	/** Dotted path; `[]` steps into every item of an array, e.g. `message.content[].type`. */
	path: string;
	/** The types it may hold. */
	types: readonly FieldType[];
	/**
	 * Whether every record of this kind carries it in the versions checked. Checked only where
	 * the field's parent is an object, so a field under a nullable or optional parent can be required.
	 */
	required: boolean;
	/** What the parser takes it to mean. */
	meaning: string;
}

/** One kind of record the parser reads, and the fields it reads from it. */
export interface RecordContract {
	/** The kind, as the source's kind function names it, e.g. `assistant` or `event_msg/token_count`. */
	kind: string;
	/** What the parser does with records of this kind. */
	use: string;
	fields: readonly FieldContract[];
}

/** A range of tool versions whose records one fixture reproduces. */
export interface FormatVersion {
	/** The tool versions, e.g. `0.143–0.173`, or `hand-written` for a fixture that covers rules, not a release. */
	versions: string;
	/** What sets this format apart from the others. */
	note: string;
	/** The day the contract was last checked against real records of these versions. */
	checked: string;
	/** The fixture folder in this format: a Claude projects dir or a Codex home. */
	fixture: string;
}

/** What TigerGrid reads from one JSONL source, and the versions it was checked against. */
export interface SourceContract {
	source: 'claude' | 'codex';
	/** Where the records live and which files are read. */
	files: string;
	/** How a record's kind is named; the source's kind function implements it. */
	kindOf: string;
	records: readonly RecordContract[];
	/**
	 * Kinds seen in real records and deliberately not read. `prefix/*` covers every kind under it.
	 * A kind in neither list is reported as unknown: new, but not a failure.
	 */
	ignored: readonly string[];
	formats: readonly FormatVersion[];
}

/** One field of a git command's output. */
export interface GitField {
	/** The `--format` placeholder, e.g. `%aI`. */
	placeholder: string;
	meaning: string;
}

/** One git command TigerGrid runs, and how it reads the output. */
export interface GitCommandContract {
	/** The `--format` string, separators included. */
	format: string;
	/** The fields, in the order the format prints them. */
	fields: readonly GitField[];
	/** What the parser does with the output. */
	use: string;
}

/** What one check of records against a contract found. */
export interface Drift {
	/** Records checked. */
	records: number;
	/** Records per kind the contract reads. */
	read: Map<string, number>;
	/** Records per kind the contract neither reads nor ignores. */
	unknown: Map<string, number>;
	/** Problems with the fields of read records, e.g. `assistant: message.id missing`, with how often. */
	problems: Map<string, number>;
	/** Records per tool version, where the records name one. */
	versions: Map<string, number>;
}
