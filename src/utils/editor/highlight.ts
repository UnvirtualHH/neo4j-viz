import { cypherSupport } from "./cypherSupport";

export const escapeHtml = (str: string): string =>
  str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Maps language-support token types onto the CSS classes in CypherEditor.css. */
const TOKEN_CLASS: Record<string, string> = {
  keyword: "keyword",
  keywordLiteral: "keyword",
  booleanLiteral: "keyword",
  label: "label",
  stringLiteral: "string",
  numberLiteral: "string",
  comment: "comment",
  function: "function",
  predicateFunction: "function",
  procedure: "function",
};

export const highlightCypher = (code: string): string => {
  const support = cypherSupport();
  let tokens: ReturnType<NonNullable<typeof support>["highlightSyntax"]> = [];
  try {
    // Plain text until the parser has loaded.
    tokens = support?.highlightSyntax(code) ?? [];
  } catch {
    // Highlighting is best effort; fall back to plain text on parser errors.
  }

  let result = "";
  let lastIndex = 0;

  for (const token of tokens) {
    const offset = token.position.startOffset;
    if (offset < lastIndex) continue;
    const before = code.slice(lastIndex, offset);
    const content = code.slice(offset, offset + token.length);
    const className = TOKEN_CLASS[token.tokenType];

    result += escapeHtml(before);
    result += className
      ? `<span class="${className}">${escapeHtml(content)}</span>`
      : escapeHtml(content);
    lastIndex = offset + token.length;
  }

  result += escapeHtml(code.slice(lastIndex));
  return result.replace(/\n/g, "<br>");
};

/**
 * The text again, invisible, with problems wrapped in underlined spans.
 * It lies exactly over the highlighted text, so the wavy lines sit under
 * the right characters. A problem at the very end (a query that stops
 * too early) gets a blank to underline.
 */
export const lintLayerHtml = (
  code: string,
  marks: readonly { start: number; end: number; severity: string }[]
): string => {
  let result = "";
  let lastIndex = 0;
  for (const mark of marks) {
    const start = Math.max(mark.start, lastIndex);
    if (start > code.length) continue;
    const end = Math.min(Math.max(mark.end, start + 1), code.length);
    result += escapeHtml(code.slice(lastIndex, start));
    const text = code.slice(start, end);
    // A line break cannot carry an underline: mark a blank in its place.
    const shown = !text || text === "\n" ? " " : escapeHtml(text);
    result += `<span class="lint-${mark.severity}">${shown}</span>`;
    if (text === "\n") result += "\n";
    lastIndex = Math.max(end, lastIndex);
  }
  result += escapeHtml(code.slice(lastIndex));
  return result.replace(/\n/g, "<br>");
};
