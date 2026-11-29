import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// tailwind-merge treats type scale names as colours and drops the size when a colour is present. Declaring the scale here fixes that.
const FONT_SIZES = [
  "heading-1",
  "heading-2",
  "heading-3",
  "heading-4",
  "heading-5",
  "heading-6",
  "body-large",
  "body-medium",
  "body-small",
  "body-extra-small",
  "stat-hero",
  "caption",
  "body-caption",
  "caption-button",
  "tooltip",
  "micro",
]

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: FONT_SIZES }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
