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
