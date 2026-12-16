import { NEW_ISSUE_URL, REPOSITORY_URL } from "@/app/links"

import type { SettingsCategory, SettingsRow, SettingsSchemaContext } from "./types"

// Keys named here must also be registered in Mnemo.Host/Settings/SettingsKeyRegistry.cs.
// The allowlist makes them writable over the API.

export const SETTINGS_SCHEMA: SettingsCategory[] = [
  {
    id: "Profile",
    icon: "user",
    title: "Profile",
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
            defaultValue: false,
          },
          {
            kind: "toggle",
            key: "App.ConfirmExit",
            title: "ConfirmExit",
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
          { kind: "custom", id: "language", title: "Language" },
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
            kind: "toggle",
            key: "Editor.SlashPreviews",
            title: "SlashPreviews",
            description: "SlashPreviewsDescription",
            defaultValue: true,
          },
          {
            kind: "dropdown",
            key: "Editor.Width",
            title: "EditorWidth",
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
            localizedValues: true,
            defaultValue: "Normal",
            options: [{ label: "Normal" }, { label: "Compact" }, { label: "Relaxed" }],
          },
          {
            kind: "dropdown",
            key: "Markdown.LineHeight",
            title: "LineSpacing",
            defaultValue: "1.5",
            options: ["1.0", "1.2", "1.4", "1.45", "1.5", "1.6", "1.8", "2.0"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.LetterSpacing",
            title: "LetterSpacing",
            defaultValue: "0.3",
            options: ["0", "0.2", "0.3", "0.4", "0.5", "0.8", "1.0", "1.5"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.FontSize",
            title: "BaseFontSize",
            defaultValue: "16px",
            options: ["12px", "13px", "14px", "15px", "16px", "17px", "18px"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.CodeFontSize",
            title: "CodeFontSize",
            defaultValue: "16px",
            options: ["12px", "13px", "14px", "15px", "16px"].map((v) => ({ value: v })),
          },
          {
            kind: "dropdown",
            key: "Markdown.MathFontSize",
            title: "MathFontSize",
            defaultValue: "16px",
            options: ["14px", "16px", "18px", "20px"].map((v) => ({ value: v })),
          },
          {
            kind: "toggle",
            key: "Markdown.RenderMath",
            title: "RenderLatexMath",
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
    keywords: ["canvas", "grid", "minimap"],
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
    keywords: ["theme", "motion", "animation", "accent", "logo"],
    section: "app",
    groups: [
      {
        id: "Theme",
        title: "Theme",
        rows: [
          { kind: "custom", id: "theme-gallery", title: "AppTheme" },
          { kind: "custom", id: "accent-picker", title: "AccentColor", description: "AccentColorDescription" },
        ],
      },
      {
        id: "Interface",
        title: "Interface",
        rows: [
          // Custom because the setting has three states that a toggle cannot show.
          { kind: "custom", id: "reduce-motion", title: "ReduceMotion" },
          {
            kind: "toggle",
            key: "Appearance.EdgeReveal",
            title: "EdgeReveal",
            description: "EdgeRevealDescription",
            defaultValue: true,
          },
        ],
      },
    ],
  },

  {
    id: "Keyboard",
    icon: "keyboard",
    title: "KeyboardCategoryTitle",
    keywords: ["shortcut", "shortcuts", "keybind", "keybinds", "hotkey", "hotkeys", "quick actions"],
    section: "app",
    page: "keyboard",
    groups: [],
  },

  {
    id: "Notifications",
    icon: "bell",
    title: "Notifications",
    keywords: ["pop-up", "toast", "inbox"],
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
            buttonLabel: "View",
            action: "open-release-notes",
          },
        ],
      },
    ],
  },

  {
    id: "Sync",
    icon: "refresh-cw",
    title: "SyncCategoryTitle",
    keywords: ["sync", "cloud", "google drive", "devices", "backup"],
    section: "app",
    page: "sync",
    groups: [],
    // Hidden where the host cannot keep the sign-in safe, since nothing on the page would work. Sync does
    // not include databases, so it is a developer mode feature, but a library with sync on keeps the page.
    visible: (context) => context.syncAvailable && (context.developerMode || context.syncOn === true),
  },

  {
    id: "Proofing",
    icon: "common/spell-check",
    title: "ProofingCategoryTitle",
    keywords: ["spelling", "spell check", "dictionary", "autocorrect", "language", "typo"],
    section: "app",
    page: "proofing",
    groups: [],
  },

  {
    id: "Storage",
    icon: "hard-drive",
    title: "StorageCategoryTitle",
    keywords: ["backup", "restore", "export", "data", "folder", "portable"],
    section: "advanced",
    page: "storage",
    groups: [],
  },

  {
    id: "About",
    icon: "info",
    title: "About",
    keywords: ["licence", "license", "credits", "open source", "repository", "github", "version"],
    section: "advanced",
    groups: [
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
            descriptionText: "Tools for testing and troubleshooting.",
          },
          {
            kind: "toggle",
            key: "App.PerformanceDiagnostics",
            titleText: "Performance diagnostics",
            descriptionText: "Record timings for navigation, rendering and storage operations.",
            defaultValue: false,
          },
          {
            kind: "toggle",
            key: "Notes.HeightCache",
            titleText: "Note height cache",
            descriptionText: "Keep measured block heights for each note on this device and use them to reserve space while scrolling.",
            defaultValue: false,
          },
          {
            kind: "dropdown",
            key: "Notes.Windowing",
            titleText: "Note windowing",
            descriptionText: "Keep only the blocks near the screen live in a long note. Takes effect when a note is opened. Auto turns it on above 300 blocks. A windowed note keeps measured heights whatever the height cache setting is.",
            defaultValue: "auto",
            options: [
              { value: "off", labelText: "Off" },
              { value: "on", labelText: "On" },
              { value: "auto", labelText: "Auto" },
            ],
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

/** The categories to list, given the current developer-gate state and what the host supports. */
export function visibleCategories(context: SettingsSchemaContext): SettingsCategory[] {
  return SETTINGS_SCHEMA.filter((c) => c.visible?.(context) ?? true)
}

/** Rows the port does not read yet. Hidden rather than deleted so unhiding one is a single removal. */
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

export function isRowHidden(row: SettingsRow, context: { developerGateUnlocked: boolean }): boolean {
  const identity = "key" in row ? row.key : "id" in row ? row.id : undefined
  if (identity === "App.DeveloperMode") return !context.developerGateUnlocked
  return identity !== undefined && UNWIRED_ROW_IDS.has(identity)
}
