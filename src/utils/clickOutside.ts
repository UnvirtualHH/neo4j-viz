import { onSettled } from "solid-js";

/** Clicks inside an element with this attribute never count as "outside". */
export const POPUP_TOGGLE_ATTR = "data-popup-toggle";

/**
 * Calls `onOutside` when the user presses outside the element or hits
 * Escape. Call it in a component body; the listeners are removed when the
 * component is disposed.
 *
 * Presses on an element marked with `data-popup-toggle` (the button that
 * opens the popup) are ignored, so that button can close it again instead
 * of closing and immediately reopening it.
 */
export function onClickOutside(
  element: () => HTMLElement | undefined,
  onOutside: () => void
) {
  onSettled(() => {
    const onPointerDown = (event: PointerEvent) => {
      const el = element();
      const target = event.target as Element | null;
      if (!el || el.contains(target)) return;
      if (target?.closest?.(`[${POPUP_TOGGLE_ATTR}]`)) return;
      onOutside();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOutside();
    };
    // Capture phase: Pixi and the viewport may stop pointer events on the
    // canvas before they bubble up to the document.
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  });
}
