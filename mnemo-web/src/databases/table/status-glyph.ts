/** The glyph a status option's pill starts with, by its group: empty, half and full circle. */

import type { IconName } from "@/components/icon/icon-registry"

import type { StatusGroup } from "./option-list"

export const STATUS_GLYPH: Readonly<Record<StatusGroup, IconName>> = { todo: "circle", doing: "contrast", done: "circle-check" }
