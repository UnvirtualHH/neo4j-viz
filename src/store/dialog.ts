import type { JSX } from "@solidjs/web";
import { createStore } from "solid-js";

type TrayDialog = {
  id: string;
  title: string;
  icon?: JSX.Element; // optional für individuelles Symbol
  restore: () => void;
};

const [trayDialogs, setTrayDialogs] = createStore<TrayDialog[]>([]);

function addToTray(dialog: TrayDialog) {
  setTrayDialogs((list) => [...list.filter((d) => d.id !== dialog.id), dialog]);
}

function removeFromTray(id: string) {
  setTrayDialogs((list) => list.filter((d) => d.id !== id));
}

export { addToTray, removeFromTray, trayDialogs };
