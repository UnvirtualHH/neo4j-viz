import { type Component, createSignal, For, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import type { Neo4jValueType } from "../../types/neo4jvalues";
import { Plus } from "../icons";
import { neo4jTypeIcons } from "../layout/Neo4jTypeIcons";

type GroupKey = "simple" | "temporal" | "structured";
type SelectableType = Exclude<
  Neo4jValueType,
  "null" | "id" | "elementId" | "any"
>;

// Labels are looked up at render time (add_property.groups.* and
// add_property.types.*) so they follow the language switch.
const groupedTypes: {
  group: GroupKey;
  types: SelectableType[];
}[] = [
  {
    group: "simple",
    types: ["string", "boolean", "integer", "float"],
  },
  {
    group: "temporal",
    types: [
      "date",
      "time",
      "localTime",
      "dateTime",
      "localDateTime",
      "duration",
    ],
  },
  {
    group: "structured",
    types: ["point", "map", "list"],
  },
];

type Props = {
  existingKeys: string[];
  onAdd: (key: string, value: any) => void;
};

const AddPropertyForm: Component<Props> = (props) => {
  const { t } = useAppContext();
  const [key, setKey] = createSignal("");
  const [value, setValue] = createSignal("");
  const [type, setType] = createSignal<Neo4jValueType>("string");
  const [showDropdown, setShowDropdown] = createSignal(false);

  const parsedValue = (): any => {
    const raw = value().trim();
    switch (type()) {
      case "integer":
        return parseInt(raw, 10);
      case "float":
        return parseFloat(raw);
      case "boolean":
        return raw === "true";
      case "date":
      case "time":
      case "dateTime":
      case "localTime":
      case "localDateTime":
      case "duration":
      case "point":
      case "map":
      case "list":
        return raw;
      default:
        return raw;
    }
  };

  const handleAdd = () => {
    const k = key().trim();
    if (!k) return;
    if (props.existingKeys.includes(k)) {
      alert(t("add_property.keyExists"));
      return;
    }
    props.onAdd(k, parsedValue());
    setKey("");
    setValue("");
    setType("string");
  };

  return (
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <input
        class="border px-2 py-1 rounded w-32"
        placeholder={t("add_property.key")}
        value={key()}
        onInput={(e) => setKey(e.currentTarget.value)}
      />

      <div class="relative">
        <button
          type="button"
          class="w-9 h-9 border border-gray-300 rounded flex items-center justify-center hover:bg-gray-100"
          title={t("add_property.chooseType")}
          onClick={() => setShowDropdown((v) => !v)}
        >
          {neo4jTypeIcons[type()]()}
        </button>

        <Show when={showDropdown()}>
          <div class="absolute z-50 mt-1 bg-white border rounded shadow text-sm w-44 max-h-64 overflow-auto">
            <For each={groupedTypes}>
              {(group) => (
                <>
                  <div class="px-2 pt-2 text-xs font-semibold text-gray-500">
                    {t(`add_property.groups.${group.group}`)}
                  </div>
                  <For each={group.types}>
                    {(option) => (
                      <li
                        class="flex items-center gap-2 px-2 py-1 hover:bg-gray-100 cursor-pointer"
                        title={t(`add_property.types.${option}`)}
                        onClick={() => {
                          setType(option);
                          setShowDropdown(false);
                        }}
                      >
                        {neo4jTypeIcons[option]()}
                        <span>{t(`add_property.types.${option}`)}</span>
                      </li>
                    )}
                  </For>
                </>
              )}
            </For>
          </div>
        </Show>
      </div>

      <Show when={type() !== "boolean"}>
        <input
          type={
            type() === "date"
              ? "date"
              : type() === "time" || type() === "localTime"
                ? "time"
                : type() === "dateTime" || type() === "localDateTime"
                  ? "datetime-local"
                  : type() === "integer" || type() === "float"
                    ? "number"
                    : "text"
          }
          class="border px-2 py-1 rounded w-40"
          placeholder={t("add_property.value")}
          value={value()}
          onInput={(e) => setValue(e.currentTarget.value)}
        />
      </Show>

      <Show when={type() === "boolean"}>
        <label class="flex items-center gap-1">
          <input
            type="checkbox"
            checked={value() === "true"}
            onChange={(e) =>
              setValue(e.currentTarget.checked ? "true" : "false")
            }
          />
          {t("add_property.true")}
        </label>
      </Show>

      <button
        type="button"
        class="w-8 h-8 flex items-center justify-center rounded bg-green-600 text-white hover:bg-green-700"
        onClick={handleAdd}
        title={t("add_property.add")}
      >
        <Plus size={16} />
      </button>
    </div>
  );
};

export default AddPropertyForm;
