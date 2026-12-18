import type { Component } from "solid-js";

export type SuggestionItem = {
  label: string;
  kind: string;
};

type AutocompleteBoxProps = {
  suggestions: SuggestionItem[];
  selectedIndex: number;
  onSelect: (label: string) => void;
};

const AutocompleteBox: Component<AutocompleteBoxProps> = (props) => {
  return (
    <div class="autocomplete-box" role="listbox">
      {props.suggestions.map((item, index) => (
        // Picked with the mouse on mousedown (before the editor loses
        // focus) or with Enter in the editor, which owns the keyboard.
        <div
          role="option"
          tabindex={-1}
          aria-selected={index === props.selectedIndex ? "true" : "false"}
          class={`autocomplete-item ${
            index === props.selectedIndex ? "selected" : ""
          }`}
          onMouseDown={() => props.onSelect(item.label)}
        >
          <span class="suggestion-label">{item.label}</span>
          <span class="suggestion-type">{item.kind}</span>
        </div>
      ))}
    </div>
  );
};

export default AutocompleteBox;
