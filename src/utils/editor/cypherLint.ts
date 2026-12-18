import { createParsingResult } from "@cypher-internals/cypherLanguageService/parserWrapper/parserWrapper.js";
import { createParsingScaffolding } from "@cypher-internals/cypherLanguageService/parserWrapper/scaffolding.js";
import { warningOnDeprecatedFunction } from "@cypher-internals/syntaxValidation/diagnostics/deprecatedFunction.js";
import { warningOnDeprecatedProcedure } from "@cypher-internals/syntaxValidation/diagnostics/deprecatedProcedure.js";
import { errorOnUndeclaredFunctions } from "@cypher-internals/syntaxValidation/diagnostics/undeclaredFunctions.js";
import { warnOnUndeclaredLabels } from "@cypher-internals/syntaxValidation/diagnostics/undeclaredLabels.js";
import { generateSyntaxDiagnostic } from "@cypher-internals/syntaxValidation/diagnostics/utils/generateSyntaxDiagnostic.js";
import type {
  DbSchema,
  SyntaxDiagnostic,
} from "@neo4j-cypher/language-support";
import { resolveCypherVersion } from "@neo4j-cypher/language-support";

/** A problem in the query, by character offsets into the whole text. */
export type LintMark = {
  start: number;
  end: number;
  severity: "error" | "warning";
  /** The package's own explanation (English). */
  message?: string;
  /**
   * Set instead of `message` for errors found by our own fallback check:
   * "unexpected" names `token`, "incomplete" means the query ends early.
   * The editor turns these into a sentence in the UI's language.
   */
  code?: "unexpected" | "incomplete";
  token?: string;
  /** 1-based, for "line 2, column 5". */
  line: number;
  column: number;
};

/**
 * Checks a query while it is typed: syntax errors, and against the
 * database schema unknown labels, functions and procedures, and
 * deprecated ones.
 *
 * The package's own `lintCypherQuery` also runs a semantic analysis
 * (unknown variables, wrong types). That part alone is a 5.7 MB module,
 * several times the rest of the editor, so it is left out on purpose:
 * the database still reports those errors when the query runs.
 */
export function lintSyntax(query: string, schema: DbSchema): LintMark[] {
  if (!query.trim()) return [];
  const parsed = createParsingResult(query, { consoleCommandsEnabled: false });
  const found: SyntaxDiagnostic[] = [];
  for (const statement of parsed.statementsParsing) {
    // A statement of only blanks and comments (after a final ";") is fine.
    if (isEmpty(statement.tokens)) continue;
    found.push(...statement.syntaxErrors);
    if (statement.cypherVersionError) found.push(statement.cypherVersionError);
    // Unknown names only make sense to report in a query that parses.
    if (statement.syntaxErrors.length > 0) continue;
    found.push(
      ...warnOnUndeclaredLabels(statement, schema),
      ...errorOnUndeclaredFunctions(statement, schema),
      ...undeclaredProcedures(statement, schema),
      ...warningOnDeprecatedFunction(statement, schema),
      ...warningOnDeprecatedProcedure(statement, schema)
    );
  }
  const marks: LintMark[] = found.map((d) => ({
    start: Math.max(0, d.offsets.start),
    end: Math.max(0, d.offsets.end),
    // LSP severities: 1 error, 2 warning (and 3/4 hints, shown as warnings).
    severity: d.severity === 1 ? ("error" as const) : ("warning" as const),
    message: d.message,
    line: d.range.start.line + 1,
    column: d.range.start.character + 1,
  }));
  // The fast parser leaves many syntax errors (a missing bracket, say) to
  // the semantic analysis left out above. Where it reported nothing but
  // the grammar does not match, report where matching stopped.
  if (!marks.some((m) => m.severity === "error")) {
    marks.push(...grammarErrors(query));
  }
  return marks.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Only blanks, comments and the end: what follows a final ";". The
 * package counts comments as content there and reports a missing
 * statement, though Neo4j runs such a query fine.
 */
function isEmpty(
  tokens: readonly { type: number; channel: number; text?: string | null }[]
): boolean {
  return tokens.every(
    (t) => t.type === -1 || t.channel !== 0 || !t.text?.trim()
  );
}

/** The first place each statement stops matching the Cypher grammar. */
function grammarErrors(query: string): LintMark[] {
  const marks: LintMark[] = [];
  for (const { parser, tokens } of createParsingScaffolding(query)
    .statementsScaffolding) {
    if (isEmpty(tokens)) continue;
    let first: LintMark | null = null;
    parser.removeErrorListeners();
    parser.addErrorListener({
      syntaxError: (_recognizer, symbol, line, column) => {
        if (first || !symbol) return;
        const atEnd = symbol.type === -1; // EOF
        const start = atEnd
          ? Math.max(0, query.trimEnd().length - 1)
          : symbol.start;
        first = {
          start,
          end: atEnd ? start + 1 : symbol.stop + 1,
          severity: "error",
          code: atEnd ? "incomplete" : "unexpected",
          token: atEnd ? undefined : (symbol.text ?? undefined),
          line,
          column: column + 1,
        };
      },
      reportAmbiguity: () => {},
      reportAttemptingFullContext: () => {},
      reportContextSensitivity: () => {},
    });
    parser.statementsOrCommands();
    if (first) marks.push(first);
  }
  return marks;
}

type Statement = ReturnType<
  typeof createParsingResult
>["statementsParsing"][number];

/** The package checks procedures only inside its full lint; same check here. */
function undeclaredProcedures(
  statement: Statement,
  schema: DbSchema
): SyntaxDiagnostic[] {
  if (!schema.procedures) return [];
  const version = resolveCypherVersion(statement.cypherVersion, schema);
  const procedures = schema.procedures[version] ?? {};
  return statement.collectedProcedures
    .filter((p) => !procedures[p.name])
    .map((p) =>
      generateSyntaxDiagnostic(
        p.rawText,
        p,
        1,
        `Procedure ${p.name} is not present in the database.`
      )
    );
}
