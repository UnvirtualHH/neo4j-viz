import { type Component, createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { captionFor } from "../../graph/style";
import { autoDockPosition } from "../dialog/autoDockPosition";
import FloatingDialog from "../dialog/FloatingDialog";
import { ClipboardCopy, Plus, Trash } from "../icons";
import AddPropertyForm from "./AddProperty";
import EditableProp, { cypherValue, displayValue } from "./EditableProp";
import LabelEditor from "./LabelEditor";

/** Everything Save sends: properties, and labels or type if they changed. */
export type SaveChange = {
  updates: Record<string, unknown>;
  toRemove: string[];
  /** A node's new labels (only when changed). */
  labels?: string[];
  /** A relationship's new type (only when changed). */
  type?: string;
};

type PropertiesDialogProps = {
  data: Record<string, unknown>;
  /** Node labels, or the relationship type. */
  labels?: string[];
  /** For a relationship: captions of its start and end node. */
  endpoints?: [string, string];
  type?: "node" | "relationship";
  onClose: () => void;
  elementId?: string;
  onSave?: (change: SaveChange) => void;
  /** Delete was pressed (the caller asks and deletes). */
  onDelete?: () => void;
  /** Labels and relationship types offered while typing. */
  suggestions?: { labels: readonly string[]; types: readonly string[] };
};

const PropertiesDialog: Component<PropertiesDialogProps> = (props) => {
  const { t } = useAppContext();
  // Writable derived signals: they reset whenever props.data changes.
  const [localData, setLocalData] = createSignal(() => ({ ...props.data }));
  const [deletedKeys, setDeletedKeys] = createSignal<Set<string>>(() => {
    void props.data;
    return new Set<string>();
  });
  const [localLabels, setLocalLabels] = createSignal(() => [
    ...(props.labels ?? []),
  ]);
  const [showAddProp, setShowAddProp] = createSignal(false);
  const [copied, setCopied] = createSignal(false);

  const isNode = () => props.type !== "relationship";

  /**
   * What the dialog is about, as the graph shows it: a node's caption
   * (following edits as they are typed), or "start → end".
   */
  const heading = () => {
    if (!isNode()) {
      return props.endpoints
        ? `${props.endpoints[0]} → ${props.endpoints[1]}`
        : t("properties_dialog.relationship");
    }
    return (
      captionFor({
        id: props.elementId ?? "",
        labels: localLabels(),
        properties: localData(),
      }) || t("properties_dialog.node")
    );
  };

  /** Neo4j element ids end in the short numeric id ("4:…:91" → "91"). */
  const shortId = () => props.elementId?.split(":").pop() ?? "";

  const sortedKeys = () =>
    Object.keys(localData()).sort((a, b) => a.localeCompare(b));

  /** New, or a value other than the stored one. */
  const isChanged = (key: string) =>
    !(key in props.data) ||
    displayValue(props.data[key]) !== displayValue(localData()[key]);

  const original = () => props.labels ?? [];
  /** Labels added and removed (for a relationship: 1 if the type changed). */
  const labelChanges = () => {
    const now = localLabels();
    if (!isNode()) return now[0] !== original()[0] ? 1 : 0;
    return (
      now.filter((l) => !original().includes(l)).length +
      original().filter((l) => !now.includes(l)).length
    );
  };

  const changeCount = () =>
    deletedKeys().size + sortedKeys().filter(isChanged).length + labelChanges();

  /** Back to the values from the database, with the add form closed. */
  const discardChanges = () => {
    setLocalData({ ...props.data });
    setDeletedKeys(new Set<string>());
    setLocalLabels([...original()]);
    setShowAddProp(false);
  };

  const save = () => {
    const updates = { ...localData() };
    const toRemove = Array.from(deletedKeys());
    for (const k of toRemove) delete updates[k];
    const change: SaveChange = { updates, toRemove };
    if (labelChanges() > 0) {
      if (isNode()) change.labels = localLabels();
      else change.type = localLabels()[0];
    }
    props.onSave?.(change);
  };

  const removeKey = (key: string) => {
    if (key in props.data) setDeletedKeys((prev) => new Set(prev).add(key));
    setLocalData((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const copyId = () => {
    if (!props.elementId) return;
    navigator.clipboard.writeText(props.elementId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <FloatingDialog
      title={heading()}
      initialPosition={autoDockPosition("top-left", { width: 440 })}
      initialSize={{ width: 440, height: 400 }}
      fitHeight
      draggable
      resizable
      closable
      minimizable
      onClose={props.onClose}
    >
      <div class="flex flex-col min-h-0 flex-1 text-sm text-white gap-3">
        {/* What it is: labels (or type) on the left, its id on the right. */}
        <div class="flex items-start gap-2">
          <LabelEditor
            kind={isNode() ? "node" : "relationship"}
            value={localLabels()}
            original={original()}
            suggestions={
              (isNode()
                ? props.suggestions?.labels
                : props.suggestions?.types) ?? []
            }
            onChange={setLocalLabels}
          />
          <Show when={props.elementId}>
            <button
              type="button"
              class="shrink-0 flex items-center gap-1.5 px-1.5 py-0.5 rounded text-xs text-slate-400 hover:text-white hover:bg-white/10"
              title={`${t("properties_dialog.copy_id")}\n${props.elementId}`}
              onClick={copyId}
            >
              <Show
                when={!copied()}
                fallback={<span>{t("properties_dialog.copied")}</span>}
              >
                <span>
                  ID{" "}
                  <span class="tabular-nums text-slate-300">{shortId()}</span>
                </span>
                <ClipboardCopy size={12} stroke-width={2} />
              </Show>
            </button>
          </Show>
        </div>

        {/* The list is the one part that scrolls; the buttons stay below it. */}
        <div class="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 space-y-2">
          <Show
            when={sortedKeys().length > 0}
            fallback={
              <Show when={!showAddProp()}>
                <p class="italic text-slate-400 py-2 px-2">
                  {t("properties_dialog.no_properties")}
                </p>
              </Show>
            }
          >
            <ul class="grid grid-cols-[auto_minmax(0,1fr)_auto]">
              <For each={sortedKeys()}>
                {(key) => {
                  // Read on use, not once: the row is kept while its value
                  // is edited or put back by Cancel.
                  const current = () => localData()[key];
                  return (
                    <EditableProp
                      keyName={key}
                      value={current()}
                      changed={isChanged(key)}
                      onChange={(val) =>
                        setLocalData((prev) => ({ ...prev, [key]: val }))
                      }
                      onCopy={() =>
                        navigator.clipboard.writeText(
                          `${key}: ${cypherValue(current())}`
                        )
                      }
                      onDelete={() => removeKey(key)}
                    />
                  );
                }}
              </For>
            </ul>
          </Show>

          <Show
            when={showAddProp()}
            fallback={
              <button
                type="button"
                class="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/5"
                onClick={() => setShowAddProp(true)}
              >
                <Plus size={14} />
                {t("properties_dialog.add_property")}
              </button>
            }
          >
            <AddPropertyForm
              existingKeys={Object.keys(localData())}
              onCancel={() => setShowAddProp(false)}
              onAdd={(k, v) => {
                setLocalData((prev) => ({ ...prev, [k]: v }));
                setDeletedKeys((prev) => {
                  const copy = new Set(prev);
                  copy.delete(k);
                  return copy;
                });
                setShowAddProp(false);
              }}
            />
          </Show>
        </div>

        <div class="shrink-0 pt-3 border-t border-white/10 flex items-center gap-2">
          <button
            type="button"
            class="flex items-center gap-1.5 px-2 py-1.5 rounded text-red-300 hover:text-white hover:bg-red-600"
            title={
              isNode()
                ? t("properties_dialog.delete_node")
                : t("properties_dialog.delete_relationship")
            }
            onClick={() => props.onDelete?.()}
          >
            <Trash size={14} stroke-width={2} />
            {t("dialog.delete")}
          </button>

          <Show when={changeCount() > 0}>
            <span class="ml-auto text-xs text-blue-300">
              {t("properties_dialog.unsaved", { count: changeCount() })}
            </span>
            <button
              type="button"
              class="px-3 py-1.5 rounded text-slate-200 hover:bg-white/10"
              onClick={discardChanges}
            >
              {t("dialog.cancel")}
            </button>
            <button
              type="button"
              class="px-3 py-1.5 rounded bg-blue-500 text-white font-semibold hover:bg-blue-600"
              onClick={save}
            >
              {t("dialog.save")}
            </button>
          </Show>
        </div>
      </div>
    </FloatingDialog>
  );
};

export default PropertiesDialog;
