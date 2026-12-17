import { createMemo, Errored, For, Loading } from "solid-js";
import { useAppContext } from "../../../AppContext";
import { getFullSchema } from "../../../service/cypher";
import { onClickOutside } from "../../../utils/clickOutside";
import { BookOpen, Circle, Tags, Workflow } from "../../icons";

const SchemaInfo = (props: { onClose: () => void }) => {
  const { t } = useAppContext();
  let popupRef: HTMLDivElement | undefined;
  onClickOutside(
    () => popupRef,
    () => props.onClose()
  );

  const schema = createMemo(() => getFullSchema());

  return (
    <div
      ref={(el) => (popupRef = el)}
      class="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 w-96 bg-white/90 backdrop-blur-md border border-gray-300 rounded-xl shadow-xl p-5 animate-slide-up text-sm text-gray-800 max-h-[70vh] overflow-y-auto"
    >
      <h3 class="font-semibold text-gray-700 mb-4 flex items-center gap-2">
        <BookOpen class="w-4 h-4" />
        {t("schema.title")}
      </h3>

      <Errored
        fallback={(err) => (
          <p class="text-red-600">
            {t("schema.loadFailed", { error: String(err()) })}
          </p>
        )}
      >
        <Loading fallback={<p>{t("schema.loading")}</p>}>
          <div class="mb-4">
            <h4 class="font-semibold text-gray-600 mb-1 flex items-center gap-2">
              <Circle class="w-4 h-4" />
              {t("schema.labels", { count: schema().labels?.length ?? 0 })}
            </h4>
            <ul class="list-disc list-inside space-y-0.5 text-gray-700">
              <For each={schema().labels}>{(label) => <li>{label}</li>}</For>
            </ul>
          </div>

          <div class="mb-4">
            <h4 class="font-semibold text-gray-600 mb-1 flex items-center gap-2">
              <Workflow class="w-4 h-4" />
              {t("schema.relationshipTypes", {
                count: schema().relationshipTypes?.length ?? 0,
              })}
            </h4>
            <ul class="list-disc list-inside space-y-0.5 text-gray-700">
              <For each={schema().relationshipTypes}>
                {(type) => <li>{type}</li>}
              </For>
            </ul>
          </div>

          <div>
            <h4 class="font-semibold text-gray-600 mb-1 flex items-center gap-2">
              <Tags class="w-4 h-4" />
              {t("schema.propertyKeys", {
                count: schema().propertyKeys?.length ?? 0,
              })}
            </h4>
            <ul class="list-disc list-inside space-y-0.5 text-gray-700">
              <For each={schema().propertyKeys}>{(key) => <li>{key}</li>}</For>
            </ul>
          </div>
        </Loading>
      </Errored>
    </div>
  );
};

export default SchemaInfo;
