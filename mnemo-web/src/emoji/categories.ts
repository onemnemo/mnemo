// Mnemo's own grouping. An emoji can sit in several categories.

export const EMOJI_CATEGORIES = [
  "recent",
  "study",
  "science",
  "medicine",
  "languages",
  "engineering",
  "people",
  "nature",
  "objects",
  "symbols",
] as const

export type EmojiCategoryId = (typeof EMOJI_CATEGORIES)[number]

// Kept beside the ids so a new category cannot forget its label.
export const EMOJI_CATEGORY_KEY: Record<EmojiCategoryId, string> = {
  recent: "CategoryRecent",
  study: "CategoryStudy",
  science: "CategoryScience",
  medicine: "CategoryMedicine",
  languages: "CategoryLanguages",
  engineering: "CategoryEngineering",
  people: "CategoryPeople",
  nature: "CategoryNature",
  objects: "CategoryObjects",
  symbols: "CategorySymbols",
}

// Filled at runtime from what the user has picked. The dataset never assigns it.
export const RECENT_CATEGORY: EmojiCategoryId = "recent"

// Every Unicode group maps to a category so the picker reaches every emoji.
export const UNICODE_GROUP_CATEGORY: Record<string, EmojiCategoryId> = {
  "Smileys & Emotion": "people",
  "People & Body": "people",
  "Animals & Nature": "nature",
  "Food & Drink": "nature",
  "Travel & Places": "objects",
  Activities: "objects",
  Objects: "objects",
  Symbols: "symbols",
  Flags: "symbols",
}

// Entries use the presentation form with U+FE0F because the bare form matches nothing.
export const CURATED_CATEGORIES: Partial<Record<EmojiCategoryId, readonly string[]>> = {
  study: [
    "📕", "📗", "📘", "📙", "📓", "📚", "📝", "✏️", "📌", "🔖", "🗂️", "📐",
    "🧮", "🎓", "⏱️", "📖", "🖊️", "📒", "📔", "📄", "📋", "📏", "🏫", "🧑‍🎓",
    "🧠", "💡", "🗒️", "⏰", "✅", "🔍",
  ],
  science: [
    "🧬", "🧪", "🔬", "🔭", "⚗️", "🧲", "⚛️", "🪐", "🌍", "🌡️", "💡", "⚙️",
    "🖥️", "🧠", "🦠", "🧫", "🌎", "🌏", "☄️", "💧", "🔥", "❄️", "🌱", "⚡",
  ],
  medicine: [
    "💊", "🩺", "🫀", "🫁", "🦴", "🩻", "💉", "🧫", "🩹", "🚑", "🥼", "🦷",
    "👁️", "🧑‍⚕️", "🏥", "🧠", "🧬", "🦠", "🩸", "😷", "🤒", "⚕️", "👩‍⚕️", "👨‍⚕️",
  ],
  languages: [
    "🇩🇪", "🇫🇷", "🇪🇸", "🇮🇹", "🇯🇵", "🇰🇷", "🇨🇳", "🇸🇪", "🇩🇰", "🇳🇴", "💬", "🗣️",
    "🔤", "📖", "🌐", "🔡", "🔠", "📢", "🗨️", "✍️", "📜", "🈯", "🈳", "🅰️", "💭",
  ],
  engineering: [
    "⚙️", "🔧", "🔨", "🛠️", "🪛", "🔩", "⚡", "🔌", "💻", "🖥️", "⌨️", "🖱️",
    "🤖", "🏗️", "🚀", "🛰️", "📡", "🧰", "⛏️", "🔋", "🧱",
  ],
}
