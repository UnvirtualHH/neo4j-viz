import { For } from "solid-js";
import { useAppContext } from "../../../AppContext";
import {
  type FavoriteEntry,
  favorites,
  removeQueryFromFavorites,
} from "../../../store/favorites";
import { onClickOutside } from "../../../utils/clickOutside";
import { Star, Trash2 } from "../../icons";

const Favorites = (props: {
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
        <Star class="w-4 h-4" />
        {t("favorites.title")}
      </h3>

      <div class="space-y-2">
        <For
          each={favorites()}
          fallback={<p class="text-gray-500 italic">{t("favorites.empty")}</p>}
        >
          {(query: FavoriteEntry) => (
            <div class="flex items-start justify-between gap-2 p-2 bg-gray-100 rounded-lg hover:bg-gray-200 transition">
              <button
                type="button"
                onClick={() => props.onSelect(query.query)}
                class="text-left text-gray-800 text-sm whitespace-pre-wrap break-words flex-1"
              >
                {query.query}
              </button>
              <button
                type="button"
                onClick={() => removeQueryFromFavorites(query.query)}
                class="text-red-500 hover:text-red-700"
                title={t("favorites.remove")}
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </For>
      </div>
    </div>
  );
};

export default Favorites;
