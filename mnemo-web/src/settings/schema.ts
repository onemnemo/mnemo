import { NEW_ISSUE_URL, REPOSITORY_URL } from "@/app/links"

import type { SettingsCategory, SettingsRow } from "./types"

// The settings tree. Mirrors SettingsViewModel.RebuildCategories: same categories in
// the same order, same storage keys, same defaults, same option lists.
//
// Keys named here must also be registered in Mnemo.Host/Settings/SettingsKeyRegistry,
// that allowlist is what makes them readable and writable over the API.

/** Every category, in nav order. Filter with `visibleCategories` before rendering. */
export const SETTINGS_SCHEMA: SettingsCategory[] = [
  {
    id: "Profile",
    icon: "user",
    title: "Profile",
    subtitle: "AccountSubtitle",
    section: "you",
    groups: [
      {
        id: "Identity",
        title: "Identity",
        rows: [
          {
            kind: "custom",
            id: "profile-picture",
            title: "ProfilePicture",
            description: "ProfilePictureDescription",
          },
          {
            kind: "text",
            key: "User.DisplayName",
            title: "DisplayName",
            defaultValue: "John Doe",
          },
          {
            kind: "custom",
            id: "profile-colour",
            title: "ProfileColour",
            description: "ProfileColourDescription",
          },
        ],
      },
    ],
  },

  {
    id: "General",
    icon: "settings-2",
    title: "General",
    subtitle: "GeneralSubtitle",
    section: "app",
    groups: [
      {
        id: "Startup",
        title: "Startup",
        rows: [
          {
            kind: "toggle",
            key: "App.LaunchAtStartup",
            title: "LaunchAtStartup",
            description: "LaunchAtStartupDescription",
            defaultValue: false,
          },
          // Grouped with startup rather than given a group of its own: this and the
          // row above are the two ends of a session, and neither fills a section.
          {
            kind: "toggle",
            key: "App.ConfirmExit",
            title: "ConfirmExit",
            description: "ConfirmExitDescription",
            defaultValue: true,
          },
          {
            kind: "dropdown",
            key: "App.OpenTo",
            title: "OpenTo",
            description: "OpenToDescription",
            defaultValue: "last",
            options: [
              { value: "last", label: "OpenToLast" },
              { value: "overview", label: "OpenToOverview" },
              { value: "notes", label: "OpenToNotes" },
              { value: "flashcards", label: "OpenToFlashcards" },
            ],
          },
        ],
      },
      {
        id: "LanguageAndRegion",
        title: "LanguageAndRegion",
        rows: [
          { kind: "custom", id: "language", title: "Language", description: "LanguageDescription" },
        ],
      },
      {
        id: "Experience",
        title: "Experience",
        rows: [
          {
            kind: "toggle",
            key: "App.EnableGamification",
            title: "EnableGamification",
            description: "EnableGamificationDescription",
            defaultValue: true,
          },
          // Untranslated in the desktop too; the literals are carried over verbatim.
          {
            kind: "toggle",
            key: "App.DeveloperMode",
            title: "DeveloperModeTitle",
            description: "DeveloperModeDescription",
            defaultValue: false,
          },
        ],
      },
    ],
  },

  {
    id: "Editor",
    icon: "notebook-text",
    title: "Editor",
    subtitle: "EditorSubtitle",
    section: "modules",
    groups: [
      {
        id: "WritingExperience",
        title: "WritingExperience",
        rows: [
          {
            kind: "toggle",
            key: "Editor.AutoSave",
            title: "AutoSave",
            description: "AutoSaveDescription",
            defaultValue: true,
          },
          {
            kind: "dropdown",
            key: "Editor.Width",
            title: "EditorWidth",
            description: "EditorWidthDescription",
            localizedValues: true,
            defaultValue: "Wide",
            options: [
              { label: "SuperCompact" },
              { label: "Compact" },
              { label: "Wide" },
              { label: "SuperWide" },
            ],
          },
          {
            kind: "dropdown",
            key: "Editor.EquationAlign",
            title: "BlockEquations",
            description: "BlockEquationsDescription",
            defaultValue: "centre",
            options: [
              { value: "centre", label: "EquationAlignCentred" },
              { value: "left", label: "EquationAlignLeft" },
            ],
          },
        ],
      },
      {
        id: "MarkdownRendering",
        title: "MarkdownRendering",
        rows: [
          {
            kind: "dropdown",
            key: "Markdown.BlockSpacing",
            title: "BlockSpacing",
            description: "BlockSpacingDescription",
            localizedValues: true,
            defaultValue: "Normal",
            options: [{ label: "Normal" }, { label: "Compact" }, { label: "Relaxed" }],
          },
          {
            kind: "dropdown",
            key: "Markdown.LineHeight",
            title: "LineSpacing",
            description: "LineSpacingDescription",
            defaultValue: "1.5",
            options: ["1.0", "1.2", "1.4", "1.45", "1.5", "1.6", "1.8", "2.0"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.LetterSpacing",
            title: "LetterSpacing",
            description: "LetterSpacingDescription",
            defaultValue: "0.3",
            options: ["0", "0.2", "0.3", "0.4", "0.5", "0.8", "1.0", "1.5"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.FontSize",
            title: "BaseFontSize",
            description: "BaseFontSizeDescription",
            defaultValue: "16px",
            options: ["12px", "13px", "14px", "15px", "16px", "17px", "18px"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.CodeFontSize",
            title: "CodeFontSize",
            description: "CodeFontSizeDescription",
            defaultValue: "16px",
            options: ["12px", "13px", "14px", "15px", "16px"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.MathFontSize",
            title: "MathFontSize",
            description: "MathFontSizeDescription",
            defaultValue: "16px",
            options: ["14px", "16px", "18px", "20px"].map((v) => ({ value: v })),
          },
          {
            kind: "toggle",
            key: "Markdown.RenderMath",
            title: "RenderLatexMath",
            description: "RenderLatexMathDescription",
            defaultValue: true,
          },
        ],
      },
    ],
  },

  {
    id: "Flashcards",
    icon: "square-stack",
    title: "Flashcards",
    subtitle: "FlashcardsSubtitle",
    keywords: ["review", "presets", "scheduling", "retention", "limits", "learning steps"],
    section: "modules",
    groups: [
      {
        id: "Review",
        rows: [
          { kind: "custom", id: "day-start-hour", title: "DayStartHour", description: "DayStartHourDescription" },
          {
            kind: "action",
            id: "review-presets",
            title: "ReviewPresets",
            description: "ReviewPresetsDescription",
            buttonLabel: "ReviewPresetsButton",
            action: "open-review-presets",
          },
          { kind: "custom", id: "shared-limit", title: "SharedLimit", description: "SharedLimitDescription" },
        ],
      },
    ],
  },

  {
    id: "Mindmap",
    icon: "network",
    title: "Mindmap",
    subtitle: "MindmapSubtitle",
    section: "modules",
    groups: [
      {
        id: "Interaction",
        title: "Interaction",
        rows: [
          {
            kind: "dropdown",
            key: "Mindmap.MinimapVisibility",
            title: "ShowMinimap",
            description: "ShowMinimapDescription",
            defaultValue: "Auto",
            options: ["Auto", "On", "Off"].map((v) => ({ value: v })),
          },
        ],
      },
    ],
  },

  {
    id: "Appearance",
    icon: "palette",
    title: "Appearance",
    subtitle: "AppearanceSubtitle",
    section: "app",
    groups: [
      {
        id: "Theme",
        title: "Theme",
        rows: [
          { kind: "custom", id: "theme-gallery", title: "AppTheme", description: "AppThemeDescription" },
          { kind: "custom", id: "accent-picker", title: "AccentColor", description: "AccentColorDescription" },
        ],
      },
      {
        id: "Interface",
        title: "Interface",
        rows: [
          // Custom rather than a plain toggle because there are three states to
          // represent, not two: on, off, and following the operating system because the
          // user has not chosen. A toggle cannot show the third.
          { kind: "custom", id: "reduce-motion", title: "ReduceMotion", description: "ReduceMotionDescription" },
          {
            kind: "toggle",
            key: "Appearance.EdgeReveal",
            title: "EdgeReveal",
            description: "EdgeRevealDescription",
            defaultValue: true,
          },
        ],
      },
      {
        id: "Logo",
        title: "Logo",
        rows: [
          { kind: "custom", id: "logo-gallery", title: "LogoChoice", description: "LogoChoiceDescription" },
        ],
      },
    ],
  },

  {
    id: "Keyboard",
    icon: "keyboard",
    title: "KeyboardCategoryTitle",
    subtitle: "KeyboardSubtitle",
    // The page is called Keyboard; nobody looking for one goes hunting for that word.
    keywords: ["shortcut", "shortcuts", "keybind", "keybinds", "hotkey", "hotkeys", "quick actions"],
    section: "app",
    // Its own surface: a searchable catalogue with a recorder in every row is not a
    // list of label/control pairs, and the rest of settings is nothing but those.
    page: "keyboard",
    groups: [],
  },

  {
    id: "Notifications",
    icon: "bell",
    title: "Notifications",
    subtitle: "NotificationsSubtitle",
    section: "app",
    groups: [
      {
        id: "InApp",
        title: "InApp",
        rows: [
          {
            kind: "toggle",
            key: "App.EnableToasts",
            title: "EnableToasts",
            description: "EnableToastsDescription",
            defaultValue: true,
          },
        ],
      },
    ],
  },

  {
    id: "Updates",
    icon: "download",
    title: "UpdatesCategoryTitle",
    subtitle: "UpdatesSubtitle",
    keywords: ["version", "channel", "beta", "release", "upgrade"],
    section: "app",
    groups: [
      {
        id: "Updates",
        title: "UpdatesGroupTitle",
        rows: [
          {
            kind: "toggle",
            key: "Updates.AutoCheck",
            title: "AutoCheckUpdates",
            description: "AutoCheckUpdatesDescription",
            defaultValue: true,
          },
          { kind: "custom", id: "check-for-updates", title: "CheckForUpdatesNow" },
          { kind: "custom", id: "release-channel", title: "ReleaseChannel" },
          {
            kind: "toggle",
            key: "Updates.ShowWhatsNew",
            title: "ShowWhatsNew",
            description: "ShowWhatsNewDescription",
            defaultValue: true,
          },
          {
            kind: "action",
            id: "release-notes",
            title: "ReleaseNotes",
            description: "ReleaseNotesDescription",
            buttonLabel: "View",
            action: "open-release-notes",
          },
        ],
      },
    ],
  },

  {
    id: "Proofing",
    icon: "common/spell-check",
    title: "ProofingCategoryTitle",
    subtitle: "ProofingSubtitle",
    // Nobody hunting for the red underlines looks for the word "proofing".
    keywords: ["spelling", "spell check", "dictionary", "autocorrect", "language", "typo"],
    section: "app",
    // Its own surface: a language catalogue and a word list are not label and
    // control pairs, and the rest of settings is nothing but those.
    page: "proofing",
    groups: [],
  },

  {
    id: "Storage",
    icon: "hard-drive",
    title: "StorageCategoryTitle",
    subtitle: "StorageSubtitle",
    keywords: ["backup", "restore", "export", "data", "folder", "portable"],
    section: "advanced",
    page: "storage",
    groups: [],
  },

  {
    id: "About",
    icon: "info",
    title: "About",
    subtitle: "AboutSubtitle",
    keywords: ["licence", "license", "credits", "open source", "repository", "github", "version"],
    section: "advanced",
    groups: [
      // Untitled: the identity block is the page's own header, not a section of it.
      { id: "Identity", rows: [{ kind: "custom", id: "about-identity" }] },
      {
        id: "Project",
        title: "Project",
        rows: [
          {
            kind: "action",
            id: "repository",
            title: "Repository",
            description: "RepositoryDescription",
            buttonLabel: "ViewOnGitHub",
            href: REPOSITORY_URL,
          },
          {
            kind: "action",
            id: "licence",
            title: "Licence",
            description: "LicenceDescription",
            buttonLabel: "ReadIt",
            href: `${REPOSITORY_URL}/blob/main/LICENSE`,
          },
          {
            kind: "action",
            id: "third-party-licences",
            title: "ThirdPartyLicences",
            description: "ThirdPartyLicencesDescription",
            buttonLabel: "View",
            href: `${REPOSITORY_URL}/blob/main/THIRD-PARTY-NOTICES`,
          },
        ],
      },
      {
        id: "Support",
        title: "Support",
        rows: [
          {
            kind: "action",
            id: "log-folder",
            title: "LogFolder",
            description: "LogFolderDescription",
            buttonLabel: "OpenFolder",
            action: "open-log-folder",
          },
          {
            kind: "action",
            id: "report-problem",
            title: "ReportProblem",
            description: "ReportProblemDescription",
            buttonLabel: "ReportProblemButton",
            href: NEW_ISSUE_URL,
          },
        ],
      },
    ],
  },

  {
    id: "Developer",
    icon: "terminal",
    // Untranslated in the desktop; carried over as-is.
    title: "Developer",
    section: "advanced",
    visible: (context) => context.developerMode,
    groups: [
      {
        id: "DeveloperTools",
        title: "Developer tools",
        rows: [
          {
            kind: "notice",
            id: "developer-notice",
            titleText: "Reserved for developers",
            descriptionText: "These settings are diagnostic tools, not product features.",
          },
          {
            kind: "toggle",
            key: "App.PerformanceDiagnostics",
            titleText: "Performance diagnostics",
            descriptionText: "Record timings for navigation, rendering and storage operations.",
            defaultValue: false,
          },
          {
            kind: "action",
            id: "preview-whats-new",
            titleText: "Preview what's new",
            descriptionText: "Opens the what's new dialog with placeholder highlights.",
            buttonLabelText: "Preview",
            action: "preview-whats-new",
          },
        ],
      },
    ],
  },
]

/** The categories to list, given the current developer-gate state. */
export function visibleCategories(context: {
  developerGateUnlocked: boolean
  developerMode: boolean
}): SettingsCategory[] {
  return SETTINGS_SCHEMA.filter((c) => c.visible?.(context) ?? true)
}

/**
 * Rows that persist a setting nothing in the port reads yet. A visible control the
 * app quietly ignores is worse than no control: it tells the user they changed
 * something when they did not. Hidden here rather than deleted, since the fix for
 * each is to wire it up, not to re-author the row; unhiding is then a one-line
 * removal from this set.
 */
const UNWIRED_ROW_IDS = new Set<string>([
  "Markdown.BlockSpacing",
  "Markdown.LineHeight",
  "Markdown.LetterSpacing",
  "Markdown.CodeFontSize",
  "Markdown.MathFontSize",
  "Markdown.RenderMath",
  "App.EnableGamification",
  "App.PerformanceDiagnostics",
])

/**
 * True when a row should be hidden outright, for one of two reasons: the
 * Developer-mode switch waits for its 7-tap gate, or the row is in
 * {@link UNWIRED_ROW_IDS}. Identified by storage key for value rows, or by id for
 * the custom rows that have no key of their own.
 */
export function isRowHidden(row: SettingsRow, context: { developerGateUnlocked: boolean }): boolean {
  const identity = "key" in row ? row.key : "id" in row ? row.id : undefined
  if (identity === "App.DeveloperMode") return !context.developerGateUnlocked
  return identity !== undefined && UNWIRED_ROW_IDS.has(identity)
}

/** The Developer category's title is untranslated, so the nav renders it literally. */
export const UNTRANSLATED_CATEGORY_TITLES: Record<string, string> = {
  Developer: "Developer",
}
