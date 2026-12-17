import { For } from "solid-js";
import { useAppContext } from "../../../AppContext";
import {
  addQueryToFavorites,
  isFavorite,
  removeQueryFromFavorites,
} from "../../../store/favorites";
import { queryHistory } from "../../../store/history";
import { onClickOutside } from "../../../utils/clickOutside";
import { formatTimeAgo } from "../../../utils/time";
import { Clock, Star } from "../../icons";

const History = (props: {
  onSelect: (query: string) => void;
  onClose: () => void;
}) => {
  const { t } = useAppContext();
  let popupRef: HTMLDivElement | undefined;

  onClickOutside(
    () => popupRef,
    () => props.onClose()
  );

  return (
    <div
      ref={(el) => (popupRef = el)}
      class="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 w-96 bg-white/90 backdrop-blur-md border border-gray-300 rounded-xl shadow-xl p-4 animate-slide-up text-sm max-h-[60vh] overflow-y-auto"
    >
      <h3 class="font-semibold text-gray-700 mb-3 flex items-center gap-2">
        <Clock class="w-4 h-4" />
        {t("history.title")}
      </h3>

      <div class="space-y-2">
        <For each={queryHistory()}>
          {(entry) => {
            const favorite = () => isFavorite(entry.query);
            return (
              <div class="relative group">
                <button
                  type="button"
                  onClick={() => props.onSelect(entry.query)}
                  title={entry.query}
                  class="w-full text-left border border-gray-200 rounded-lg p-2 bg-white hover:bg-gray-50 transition flex flex-col items-start pr-8"
                >
                  <pre class="font-mono text-gray-800 whitespace-pre-wrap text-xs leading-snug max-h-16 overflow-hidden">
                    {entry.query}
                  </pre>
                  <span
                    class="text-xs text-gray-400 mt-1"
                    title={new Date(entry.timestamp).toLocaleString()}
                  >
                    {formatTimeAgo(entry.timestamp, (unit, count) =>
                      t(`history.ago.${unit}`, { count })
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (favorite()) {
                      removeQueryFromFavorites(entry.query);
                    } else {
                      addQueryToFavorites(entry.query);
                    }
                  }}
                  class="absolute top-2 right-2 transition"
                  title={
                    favorite()
                      ? t("cypher_editor.removeFromFavorites")
                      : t("cypher_editor.addToFavorits")
                  }
                >
                  <Star
                    class={`w-4 h-4 transition ${
                      favorite()
                        ? "text-yellow-400 fill-yellow-400"
                        : "text-gray-300 hover:text-yellow-400"
                    }`}
                  />
                </button>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
};

export default History;
