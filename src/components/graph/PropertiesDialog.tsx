import { type Component, createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { captionFor, styleForLabel, textColorFor } from "../../graph/style";
import { deleteByElementId } from "../../service/cypher";
import { autoDockPosition } from "../dialog/autoDockPosition";
import ConfirmDialog from "../dialog/ConfirmDialog";
import FloatingDialog from "../dialog/FloatingDialog";
import { ClipboardCopy, Plus, Trash } from "../icons";
import AddPropertyForm from "./AddProperty";
import EditableProp, { cypherValue, displayValue } from "./EditableProp";

type PropertiesDialogProps = {
  data: Record<string, any>;
  /** Node labels, or the relationship type. */
  labels?: string[];
  /** For a relationship: captions of its start and end node. */
  endpoints?: [string, string];
  type?: "node" | "relationship";
  onClose: () => void;
  elementId?: string;
  onUpdateAll?: (updates: Record<string, any>, toRemove: string[]) => void;
  /** Called after the element was deleted in the database. */
  onDeleted?: () => void;
};

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

const PropertiesDialog: Component<PropertiesDialogProps> = (props) => {
  const { t } = useAppContext();
  // Writable derived signals: they reset whenever props.data changes.
  const [localData, setLocalData] = createSignal(() => ({ ...props.data }));
  const [deletedKeys, setDeletedKeys] = createSignal<Set<string>>(() => {
    void props.data;
    return new Set<string>();
  });
  const [showConfirm, setShowConfirm] = createSignal(false);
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
        labels: props.labels ?? [],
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

  const changeCount = () =>
    deletedKeys().size + sortedKeys().filter(isChanged).length;

  /** Back to the values from the database, with the add form closed. */
  const discardChanges = () => {
    setLocalData({ ...props.data });
    setDeletedKeys(new Set<string>());
    setShowAddProp(false);
  };

  const save = () => {
    const updates = { ...localData() };
    const toRemove = Array.from(deletedKeys());
    for (const k of toRemove) delete updates[k];
    props.onUpdateAll?.(updates, toRemove);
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
          <div class="flex flex-wrap gap-1 flex-1 min-w-0">
            <For each={props.labels ?? []}>
              {(label) => (
                <span
                  class={[
                    "px-2 py-0.5 text-xs font-medium border border-black/10",
                    isNode() ? "rounded-full" : "rounded",
                  ]}
                  style={
                    isNode()
                      ? {
                          background: hex(styleForLabel(label).color),
                          color: hex(textColorFor(styleForLabel(label).color)),
                        }
                      : { background: "#475569", color: "white" }
                  }
                >
                  {isNode() ? label : `:${label}`}
                </span>
              )}
            </For>
          </div>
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
            onClick={() => setShowConfirm(true)}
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

      <Show when={showConfirm()}>
        <ConfirmDialog
          message={t("properties_dialog.confirm_delete")}
          onCancel={() => setShowConfirm(false)}
          onConfirm={async () => {
            try {
              await deleteByElementId(props.type, props.elementId!);
              setShowConfirm(false);
              props.onDeleted?.();
              props.onClose();
            } catch (err) {
              console.error("Fehler beim Löschen:", err);
              alert(t("properties_dialog.delete_failed"));
            }
          }}
        />
      </Show>
    </FloatingDialog>
  );
};

export default PropertiesDialog;
