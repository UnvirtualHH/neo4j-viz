import type { JSX } from "@solidjs/web";
import { type Component, createSignal, onSettled, Show } from "solid-js";
import { useAppContext } from "../../AppContext";
import { addToTray } from "../../store/dialog";
import { EyeOff, Maximize2, Minimize2, X } from "../icons";
import "./FloatingDialog.css";

type FloatingDialogProps = {
  title: string;
  initialPosition?: { x: number; y: number };
  initialSize?: { width: number; height: number };
  closable?: boolean;
  resizable?: boolean;
  /**
   * As tall as the content (within limits) until the user resizes the
   * dialog; from then on it keeps the height they chose.
   */
  fitHeight?: boolean;
  minimizable?: boolean;
  draggable?: boolean;
  trayable?: boolean;
  onClose?: () => void;
  children: JSX.Element;
  class?: string;
};

const FloatingDialog: Component<FloatingDialogProps> = (props) => {
  const { t } = useAppContext();
  const [hiddenToTray, setHiddenToTray] = createSignal(false);
  const [animatingOut, setAnimatingOut] = createSignal(false);
  const [minimized, setMinimized] = createSignal(false);
  const [_minimating, setMinimating] = createSignal(false);
  const [position, setPosition] = createSignal(
    () => props.initialPosition ?? { x: 100, y: 100 }
  );
  const [size, setSize] = createSignal(
    () => props.initialSize ?? { width: 340, height: 300 }
  );
  const [dragging, setDragging] = createSignal(false);
  const [resizing, setResizing] = createSignal(false);
  // Becomes true once the user resizes a fitHeight dialog by hand.
  const [heightChosen, setHeightChosen] = createSignal(false);
  const fitting = () => props.fitHeight === true && !heightChosen();
  let dialogRef: HTMLDivElement | undefined;

  let dragOffset = { x: 0, y: 0 };
  let resizeStart = { x: 0, y: 0, width: 0, height: 0 };

  const onMouseDownHeader = (e: MouseEvent) => {
    setDragging(true);
    dragOffset = {
      x: e.clientX - position().x,
      y: e.clientY - position().y,
    };
  };

  const onMouseDownResize = (e: MouseEvent) => {
    setResizing(true);
    resizeStart = {
      x: e.clientX,
      y: e.clientY,
      width: size().width,
      // While fitting, the height on screen is the one to start from.
      height: fitting()
        ? (dialogRef?.offsetHeight ?? size().height)
        : size().height,
    };
    setHeightChosen(true);
    e.stopPropagation();
  };

  const onMouseMove = (e: MouseEvent) => {
    if (props.draggable && dragging()) {
      setPosition({
        x: e.clientX - dragOffset.x,
        y: e.clientY - dragOffset.y,
      });
    }
    if (props.resizable && resizing()) {
      setSize({
        width: Math.max(200, resizeStart.width + (e.clientX - resizeStart.x)),
        height: Math.max(100, resizeStart.height + (e.clientY - resizeStart.y)),
      });
    }
  };

  const stopAll = () => {
    setDragging(false);
    setResizing(false);
  };

  onSettled(() => {
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", stopAll);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", stopAll);
    };
  });

  const minimizeWithAnimation = () => {
    setMinimating(true);
    setTimeout(() => {
      setMinimized(!minimized());
      setMinimating(false);
    }, 200);
  };

  const trayWithAnimation = () => {
    setAnimatingOut(true);
    setTimeout(() => {
      setHiddenToTray(true);
      setAnimatingOut(false);
      addToTray({
        id: props.title,
        title: props.title,
        restore: () => setHiddenToTray(false),
      });
    }, 300);
  };

  return (
    <Show when={!hiddenToTray()}>
      <div
        ref={(el) => {
          dialogRef = el;
        }}
        class={[
          "floating-dialog",
          dragging() ? "glass" : "bg-slate-700",
          props.class,
          animatingOut() ? "fade-slide-out" : "fade-slide-in",
          { minimized: minimized(), "fit-height": fitting() },
        ]}
        style={{
          top: `${position().y}px`,
          left: `${position().x}px`,
          width: `${size().width}px`,
          height: minimized() || fitting() ? "auto" : `${size().height}px`,
          position: "absolute",
          "z-index": 2000,
        }}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: moving the dialog by dragging its title bar is a mouse-only extra; every control in it is a button */}
        <div class="floating-dialog-header" onMouseDown={onMouseDownHeader}>
          <span class="truncate">{props.title}</span>
          <div class="flex gap-1 items-center">
            <Show when={props.trayable}>
              <button
                type="button"
                class="floating-dialog-tray"
                onClick={trayWithAnimation}
                title={t("dialog.hide")}
              >
                <EyeOff size={14} />
              </button>
            </Show>
            <Show when={props.minimizable}>
              <button
                type="button"
                class="floating-dialog-minimize"
                onClick={minimizeWithAnimation}
              >
                {minimized() ? (
                  <Maximize2 size={14} />
                ) : (
                  <Minimize2 size={14} />
                )}
              </button>
            </Show>
            <Show when={props.closable}>
              <button
                type="button"
                class="floating-dialog-close"
                onClick={() => props.onClose?.()}
                title={t("dialog.close")}
              >
                <X size={14} />
              </button>
            </Show>
          </div>
        </div>

        <Show when={!minimized()}>
          <div class="floating-dialog-body">{props.children}</div>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: resizing by dragging the corner is a mouse-only extra; the dialog fits its content on its own */}
          <div
            class="resize-handle"
            onMouseDown={onMouseDownResize}
            title={t("dialog.resize")}
          />
        </Show>
      </div>
    </Show>
  );
};

export default FloatingDialog;
