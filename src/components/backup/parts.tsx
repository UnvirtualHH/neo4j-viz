import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { Check, ClipboardCopy } from "../icons";

export const primaryButton =
  "px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:hover:bg-blue-600";
export const secondaryButton =
  "px-3 py-1.5 rounded-lg bg-gray-100 text-gray-800 text-sm hover:bg-gray-200 disabled:opacity-50";
export const dangerButton =
  "px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:hover:bg-red-600";
export const field =
  "w-full px-2 py-1 rounded-md border border-gray-300 bg-white text-gray-800 text-sm outline-none focus:border-blue-500";

export const Section = (props: { title: string; children: JSX.Element }) => (
  <section class="mb-4">
    <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
      {props.title}
    </h4>
    {props.children}
  </section>
);

export type Tone = "info" | "warn" | "error" | "ok";

const tones: Record<Tone, string> = {
  info: "bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/40 dark:text-blue-100 dark:border-blue-900",
  warn: "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:border-amber-900",
  error:
    "bg-red-50 text-red-900 border-red-200 dark:bg-red-950/40 dark:text-red-100 dark:border-red-900",
  ok: "bg-green-50 text-green-900 border-green-200 dark:bg-green-950/40 dark:text-green-100 dark:border-green-900",
};

export const Note = (props: { tone?: Tone; children: JSX.Element }) => (
  <div
    class={[
      "rounded-lg border px-3 py-2 text-sm mb-3",
      tones[props.tone ?? "info"],
    ]}
    role={props.tone === "error" ? "alert" : undefined}
  >
    {props.children}
  </div>
);

/** A bar from 0 to 1, or a moving stripe when the share is unknown. */
export const Progress = (props: { share: number | null; label: string }) => (
  <div class="mb-3">
    <div class="flex justify-between text-sm text-gray-700 mb-1">
      <span>{props.label}</span>
      <Show when={props.share !== null}>
        <span class="tabular-nums">
          {Math.round((props.share ?? 0) * 100)} %
        </span>
      </Show>
    </div>
    <div
      class="h-2 rounded-full bg-gray-200 overflow-hidden"
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={
        props.share === null ? undefined : Math.round(props.share * 100)
      }
    >
      <div
        class={[
          "h-full bg-blue-500 transition-[width] duration-300",
          props.share === null ? "w-1/3 animate-pulse" : "",
        ]}
        style={
          props.share === null
            ? undefined
            : { width: `${Math.min(100, props.share * 100)}%` }
        }
      />
    </div>
  </div>
);

/** A command to copy, with a copy button. */
export const CodeBlock = (props: { code: string; label?: string }) => {
  const { t } = useAppContext();
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div class="relative group mb-2">
      <pre class="bg-slate-900 text-slate-100 rounded-lg px-3 py-2 pr-10 text-xs overflow-x-auto whitespace-pre font-mono">
        {props.code}
      </pre>
      <button
        type="button"
        class="absolute top-1.5 right-1.5 p-1 rounded text-slate-300 hover:text-white hover:bg-white/10"
        title={
          copied() ? t("backup.commands.copied") : t("backup.commands.copy")
        }
        aria-label={t("backup.commands.copy")}
        onClick={() => void copy()}
      >
        <Show when={copied()} fallback={<ClipboardCopy class="w-4 h-4" />}>
          <Check class="w-4 h-4" />
        </Show>
      </button>
    </div>
  );
};

/** A count with thousands separators in the UI language. */
export const formatCount = (n: number, locale: string) =>
  n.toLocaleString(locale === "de" ? "de-DE" : "en-US");
