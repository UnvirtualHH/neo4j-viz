/**
 * Lucide icons as Solid 2 components.
 *
 * lucide-solid still targets Solid 1 (it imports `solid-js/web`), so we take
 * the framework-neutral icon data from the `lucide` package and render it
 * ourselves. Add an icon by importing its data and wrapping it with
 * `createIcon`.
 */
import {
  AlertTriangle as AlertTriangleNode,
  AppWindow as AppWindowNode,
  BookOpen as BookOpenNode,
  Calendar as CalendarNode,
  Check as CheckNode,
  ChevronLeft as ChevronLeftNode,
  ChevronRight as ChevronRightNode,
  Circle as CircleNode,
  ClipboardCopy as ClipboardCopyNode,
  Clock as ClockNode,
  DatabaseBackup as DatabaseBackupNode,
  Database as DatabaseNode,
  Divide as DivideNode,
  Download as DownloadNode,
  EyeOff as EyeOffNode,
  FileImage as FileImageNode,
  Focus as FocusNode,
  Hash as HashNode,
  Home as HomeNode,
  type IconNode,
  Image as ImageNode,
  LayoutList as LayoutListNode,
  List as ListNode,
  LogOut as LogOutNode,
  MapPin as MapPinNode,
  Maximize2 as Maximize2Node,
  Minimize2 as Minimize2Node,
  Minus as MinusNode,
  Orbit as OrbitNode,
  Plug as PlugNode,
  Plus as PlusNode,
  Server as ServerNode,
  Settings as SettingsNode,
  Star as StarNode,
  Tags as TagsNode,
  Terminal as TerminalNode,
  Timer as TimerNode,
  Trash2 as Trash2Node,
  Trash as TrashNode,
  TreeDeciduous as TreeDeciduousNode,
  Type as TypeNode,
  Upload as UploadNode,
  User as UserNode,
  WandSparkles as WandSparklesNode,
  Workflow as WorkflowNode,
  X as XNode,
  Zap as ZapNode,
  ZoomIn as ZoomInNode,
  ZoomOut as ZoomOutNode,
} from "lucide";
import type { Component } from "solid-js";

export type IconProps = {
  size?: number | string;
  class?: string;
  strokeWidth?: number | string;
  "stroke-width"?: number | string;
};

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Serializes lucide's static icon data into SVG child markup. */
export function iconMarkup(node: IconNode): string {
  return node
    .map(([tag, attrs]) => {
      const attrText = Object.entries(attrs)
        .filter(([name, value]) => name !== "key" && value != null)
        .map(([name, value]) => `${name}="${escapeAttr(String(value))}"`)
        .join(" ");
      return `<${tag} ${attrText}/>`;
    })
    .join("");
}

export function createIcon(node: IconNode): Component<IconProps> {
  const markup = iconMarkup(node);
  return (props) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.size ?? 24}
      height={props.size ?? 24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={props.strokeWidth ?? props["stroke-width"] ?? 2}
      stroke-linecap="round"
      stroke-linejoin="round"
      class={["lucide", props.class]}
      aria-hidden="true"
      innerHTML={markup}
    />
  );
}

export const AlertTriangle = createIcon(AlertTriangleNode);
export const AppWindow = createIcon(AppWindowNode);
export const BookOpen = createIcon(BookOpenNode);
export const Calendar = createIcon(CalendarNode);
export const Check = createIcon(CheckNode);
export const ChevronLeft = createIcon(ChevronLeftNode);
export const ChevronRight = createIcon(ChevronRightNode);
export const Circle = createIcon(CircleNode);
export const ClipboardCopy = createIcon(ClipboardCopyNode);
export const Clock = createIcon(ClockNode);
export const Database = createIcon(DatabaseNode);
export const DatabaseBackup = createIcon(DatabaseBackupNode);
export const Divide = createIcon(DivideNode);
export const Download = createIcon(DownloadNode);
export const EyeOff = createIcon(EyeOffNode);
export const FileImageIcon = createIcon(FileImageNode);
export const Focus = createIcon(FocusNode);
export const Hash = createIcon(HashNode);
export const Home = createIcon(HomeNode);
export const ImageIcon = createIcon(ImageNode);
export const LayoutList = createIcon(LayoutListNode);
export const List = createIcon(ListNode);
export const LogOut = createIcon(LogOutNode);
export const MapPin = createIcon(MapPinNode);
export const Maximize2 = createIcon(Maximize2Node);
export const Minimize2 = createIcon(Minimize2Node);
export const Minus = createIcon(MinusNode);
export const Orbit = createIcon(OrbitNode);
export const Plug = createIcon(PlugNode);
export const Plus = createIcon(PlusNode);
export const Server = createIcon(ServerNode);
export const SettingsIcon = createIcon(SettingsNode);
export const Star = createIcon(StarNode);
export const Tags = createIcon(TagsNode);
export const Terminal = createIcon(TerminalNode);
export const Timer = createIcon(TimerNode);
export const Trash = createIcon(TrashNode);
export const Trash2 = createIcon(Trash2Node);
export const TreeDeciduous = createIcon(TreeDeciduousNode);
export const Type = createIcon(TypeNode);
export const Upload = createIcon(UploadNode);
export const WandSparkles = createIcon(WandSparklesNode);
export const User = createIcon(UserNode);
export const Workflow = createIcon(WorkflowNode);
export const X = createIcon(XNode);
export const Zap = createIcon(ZapNode);
export const ZoomIn = createIcon(ZoomInNode);
export const ZoomOut = createIcon(ZoomOutNode);
