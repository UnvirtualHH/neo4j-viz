import type { JSX } from "@solidjs/web";
import type { Neo4jValueType } from "../../types/neo4jvalues";
import {
  Calendar,
  Check,
  Clock,
  Divide,
  Hash,
  LayoutList,
  List,
  MapPin,
  Timer,
  Type,
} from "../icons";

export const neo4jTypeIcons: Record<
  Neo4jValueType | "id" | "elementId" | "any",
  () => JSX.Element
> = {
  string: () => <Type size={16} />,
  boolean: () => <Check size={16} />,
  integer: () => <Hash size={16} />,
  float: () => <Divide size={16} />,
  date: () => <Calendar size={16} />,
  time: () => <Clock size={16} />,
  localTime: () => <Clock size={16} />,
  dateTime: () => <Clock size={16} />,
  localDateTime: () => <Clock size={16} />,
  duration: () => <Timer size={16} />,
  point: () => <MapPin size={16} />,
  map: () => <LayoutList size={16} />,
  list: () => <List size={16} />,
  id: () => <Hash size={16} />,
  elementId: () => <Hash size={16} />,
  null: () => <Type size={16} />,
  any: () => <Type size={16} />,
};

/**
 * Text colour per kind of value, so the type is seen at a glance: text,
 * numbers, yes/no, dates and times, places, collections. Light shades,
 * readable on the dark dialogs.
 */
export const neo4jTypeColors: Record<
  Neo4jValueType | "id" | "elementId" | "any",
  string
> = {
  string: "text-sky-300",
  integer: "text-amber-300",
  float: "text-amber-300",
  boolean: "text-violet-300",
  date: "text-emerald-300",
  time: "text-emerald-300",
  localTime: "text-emerald-300",
  dateTime: "text-emerald-300",
  localDateTime: "text-emerald-300",
  duration: "text-emerald-300",
  point: "text-rose-300",
  map: "text-teal-300",
  list: "text-teal-300",
  id: "text-slate-400",
  elementId: "text-slate-400",
  null: "text-slate-400",
  any: "text-slate-400",
};
