// Only what the editor uses. Importing these by name (instead of loading the
// whole package dynamically) lets the bundler drop everything else.
export {
  autocomplete,
  highlightSyntax,
  signatureHelp,
} from "@neo4j-cypher/language-support";
export { lintSyntax } from "./cypherLint";
