import { Portal } from "@solidjs/web";
import { type Component, createSignal, For, Show } from "solid-js";
import { onClickOutside } from "../../utils/clickOutside";

export type QuickField = {
  name: string;
  placeholder: string;
  /** Offered while typing (labels or types the database already has). */
  suggestions?: readonly string[];
  mono?: boolean;
};

type Props = {
  /** Where it opens, in window coordinates. */
  at: { x: number; y: number };
  title: string;
  subtitle?: string;
  fields: QuickField[];
  submitLabel: string;
  cancelLabel: string;
  /** Resolves to an error message to show, or nothing when done. */
  onSubmit: (values: Record<string, string>) => Promise<string | undefined>;
  onCancel: () => void;
};

const WIDTH = 280;

/**
 * A small form next to the mouse for one quick step, like naming a new
 * node or a relationship type. Enter submits, Escape or a click elsewhere
 * cancels.
 */
const QuickForm: Component<Props> = (props) => {
  let ref: HTMLFormElement | undefined;
  const [values, setValues] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  const listId = `quick-${Math.random().toString(36).slice(2)}`;

  onClickOutside(
    () => ref,
    () => {
      if (!busy()) props.onCancel();
    }
  );

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (busy()) return;
    setBusy(true);
    try {
      const message = await props.onSubmit(values());
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  const left = () =>
    Math.max(8, Math.min(props.at.x + 12, window.innerWidth - WIDTH - 8));
  const top = () =>
    Math.max(8, Math.min(props.at.y + 12, window.innerHeight - 220));

  return (
    <Portal>
      <form
        ref={(el) => {
          ref = el;
        }}
        class="fixed rounded-lg border border-slate-600 bg-slate-800 text-slate-100 shadow-2xl p-3 space-y-2 text-sm"
        style={{
          left: `${left()}px`,
          top: `${top()}px`,
          width: `${WIDTH}px`,
          "z-index": 3000,
        }}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.onCancel();
          }
        }}
      >
        <div>
          <div class="font-semibold">{props.title}</div>
          <Show when={props.subtitle}>
            <div class="text-xs text-slate-400 truncate">{props.subtitle}</div>
          </Show>
        </div>

        <For each={props.fields}>
          {(field, index) => (
            <>
              <input
                ref={(el) => {
                  if (index() === 0) queueMicrotask(() => el.focus());
                }}
                class={[
                  "w-full h-8 px-2 rounded border border-slate-500 bg-black/25 text-white placeholder:text-slate-400 outline-none focus:border-blue-400",
                  field.mono ? "font-mono text-[13px]" : "",
                ]}
                placeholder={field.placeholder}
                list={
                  field.suggestions?.length
                    ? `${listId}-${field.name}`
                    : undefined
                }
                autocomplete="off"
                value={values()[field.name] ?? ""}
                onInput={(e) => {
                  const value = e.currentTarget.value;
                  setValues((prev) => ({ ...prev, [field.name]: value }));
                  setError(null);
                }}
              />
              <Show when={field.suggestions?.length}>
                <datalist id={`${listId}-${field.name}`}>
                  <For each={field.suggestions}>
                    {(item) => <option value={item} />}
                  </For>
                </datalist>
              </Show>
            </>
          )}
        </For>

        <Show when={error()}>
          <p class="text-xs text-red-300">{error()}</p>
        </Show>

        <div class="flex justify-end gap-2 pt-1">
          <button
            type="button"
            class="px-3 py-1.5 rounded text-slate-200 hover:bg-white/10"
            onClick={() => props.onCancel()}
          >
            {props.cancelLabel}
          </button>
          <button
            type="submit"
            disabled={busy()}
            class="px-3 py-1.5 rounded bg-blue-500 text-white font-semibold hover:bg-blue-600 disabled:opacity-60"
          >
            {props.submitLabel}
          </button>
        </div>
      </form>
    </Portal>
  );
};

export default QuickForm;
