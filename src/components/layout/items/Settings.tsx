import { type Locale, useAppContext } from "../../../AppContext";
import { useSetting } from "../../../store/settings";
import { setThemeMode, type ThemeMode, themeMode } from "../../../store/theme";
import { onClickOutside } from "../../../utils/clickOutside";
import { SettingsIcon } from "../../icons";

const Toggle = (props: {
  label: string;
  value: boolean;
  onToggle: () => void;
}) => {
  return (
    <button
      type="button"
      onClick={props.onToggle}
      class="flex items-center justify-between w-full py-2 px-3 rounded-lg hover:bg-gray-100 transition"
    >
      <span class="text-gray-800 font-medium">{props.label}</span>
      <span
        class={[
          "relative w-10 h-6 flex items-center rounded-full p-1 transition-colors duration-300",
          props.value ? "bg-blue-500" : "bg-gray-300",
        ]}
      >
        <span
          class={[
            "w-4 h-4 bg-white rounded-full shadow-md transform transition-transform duration-300",
            props.value ? "translate-x-4" : "translate-x-0",
          ]}
        />
      </span>
    </button>
  );
};

const locales: Locale[] = ["de", "en"];
const themes: ThemeMode[] = ["system", "light", "dark"];

const Settings = (props: { onClose: () => void }) => {
  // Not destructured: `app.locale` is a getter and must be read lazily.
  const app = useAppContext();
  const { t } = app;
  let popupRef: HTMLDivElement | undefined;

  const zoomSetting = useSetting("requireCtrlForZoom");
  const autocompleteSetting = useSetting("enableAutocomplete");
  const minimapSetting = useSetting("enableMinimap");
  const warnSetting = useSetting("warnBeforeChanges");

  onClickOutside(
    () => popupRef,
    () => props.onClose()
  );

  return (
    <div
      ref={(el) => (popupRef = el)}
      class="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 w-96 bg-white/90 backdrop-blur-md border border-gray-300 rounded-xl shadow-xl p-5 animate-slide-up text-sm text-gray-800 max-h-[70vh] overflow-y-auto"
    >
      <h3 class="font-semibold text-gray-700 mb-4 flex items-center gap-2">
        <SettingsIcon class="w-4 h-4" />
        {t("settings.title")}
      </h3>

      <div class="space-y-4">
        <section>
          <h4 class="text-xs font-bold text-gray-500 uppercase mb-1">
            {t("settings.interactions")}
          </h4>

          <Toggle
            label={t("settings.ctrlZoom")}
            value={zoomSetting.get()}
            onToggle={() => zoomSetting.set(!zoomSetting.get())}
          />

          <Toggle
            label={t("settings.minimap")}
            value={minimapSetting.get()}
            onToggle={() => minimapSetting.set(!minimapSetting.get())}
          />
        </section>
        <section>
          <h4 class="text-xs font-bold text-gray-500 uppercase mb-1">
            {t("settings.editor")}
          </h4>

          <Toggle
            label={t("settings.autocomplete")}
            value={autocompleteSetting.get()}
            onToggle={() => autocompleteSetting.set(!autocompleteSetting.get())}
          />
          <Toggle
            label={t("settings.warnBeforeChanges")}
            value={warnSetting.get()}
            onToggle={() => warnSetting.set(!warnSetting.get())}
          />
        </section>
        <section>
          <h4 class="text-xs font-bold text-gray-500 uppercase mb-1">
            {t("settings.theme")}
          </h4>

          <div class="flex gap-1 px-3 py-2">
            {themes.map((theme) => (
              <button
                type="button"
                onClick={() => setThemeMode(theme)}
                class={[
                  "flex-1 px-2 py-1 rounded text-sm border transition",
                  themeMode() === theme
                    ? "bg-blue-500 border-blue-500 text-white"
                    : "border-gray-300 text-gray-700 hover:bg-gray-100",
                ]}
              >
                {t(`settings.themes.${theme}`)}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h4 class="text-xs font-bold text-gray-500 uppercase mb-1">
            {t("settings.language")}
          </h4>

          <label class="flex items-center justify-between w-full py-2 px-3">
            <span class="sr-only">{t("settings.language")}</span>
            <select
              class="flex-1 px-2 py-1 rounded border border-gray-300 text-sm bg-white"
              title={t("settings.language")}
              value={app.locale}
              onChange={(e) => app.setLocale(e.currentTarget.value as Locale)}
            >
              {locales.map((locale) => (
                <option value={locale}>
                  {t(`settings.languages.${locale}`)}
                </option>
              ))}
            </select>
          </label>
        </section>
      </div>
    </div>
  );
};

export default Settings;
