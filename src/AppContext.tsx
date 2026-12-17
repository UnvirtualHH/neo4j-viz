import {
  type Flatten,
  flatten,
  resolveTemplate,
  type Translator,
  translator,
} from "@solid-primitives/i18n";
import {
  createContext,
  createMemo,
  createSignal,
  type ParentComponent,
  useContext,
} from "solid-js";
import de from "./i18n/de.json";
import en from "./i18n/en.json";

export type Locale = "en" | "de";
export type RawDictionary = typeof de;
export type Dictionary = Flatten<RawDictionary>;

// Both dictionaries are small, so they ship with the bundle and switching is synchronous.
const dictionaries: Record<Locale, RawDictionary> = { de, en };

const LOCALE_KEY = "locale";

function isLocale(value: string | null | undefined): value is Locale {
  return value === "de" || value === "en";
}

function initialLocale(): Locale {
  const stored = localStorage.getItem(LOCALE_KEY);
  if (isLocale(stored)) return stored;

  const browser = navigator.language.slice(0, 2).toLowerCase();
  if (isLocale(browser)) return browser;

  return "en";
}

interface AppState {
  readonly locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translator<Dictionary>;
}

const AppContext = createContext<AppState>();

export const useAppContext = () => useContext(AppContext);

const AppContextProvider: ParentComponent = (props) => {
  const [locale, setLocale] = createSignal<Locale>(initialLocale());
  const dict = createMemo(() => flatten(dictionaries[locale()]));
  const t = translator(dict, resolveTemplate);

  const state: AppState = {
    get locale() {
      return locale();
    },
    setLocale: (newLocale: Locale) => {
      setLocale(newLocale);
      localStorage.setItem(LOCALE_KEY, newLocale);
    },
    t,
  };

  return <AppContext value={state}>{props.children}</AppContext>;
};

export default AppContextProvider;
