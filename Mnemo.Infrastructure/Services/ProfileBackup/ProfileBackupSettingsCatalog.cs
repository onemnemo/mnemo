using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.ProfileBackup;

internal enum ProfileSettingClassification
{
    Portable,
    Secret,
    Retired,
    Derived,
    MachineSpecific,
}

/// <summary>Unknown keys are excluded so a future credential never enters a backup by default.</summary>
internal static class ProfileBackupSettingsCatalog
{
    private static readonly IReadOnlyDictionary<string, ProfileSettingClassification> Exact =
        new Dictionary<string, ProfileSettingClassification>(StringComparer.Ordinal)
        {
            ["User.DisplayName"] = ProfileSettingClassification.Portable,
            ["User.ProfilePicture"] = ProfileSettingClassification.Portable,
            ["User.ProfileColour"] = ProfileSettingClassification.Portable,
            ["App.Language"] = ProfileSettingClassification.Portable,
            ["Appearance.Theme"] = ProfileSettingClassification.Portable,
            ["Appearance.Accent"] = ProfileSettingClassification.Portable,
            ["Appearance.Logo"] = ProfileSettingClassification.Portable,
            ["Appearance.EdgeReveal"] = ProfileSettingClassification.Portable,
            ["App.OpenTo"] = ProfileSettingClassification.Portable,
            ["App.ConfirmExit"] = ProfileSettingClassification.Portable,
            ["App.EnableToasts"] = ProfileSettingClassification.Portable,
            ["App.EnableGamification"] = ProfileSettingClassification.Portable,
            ["App.ReduceMotion"] = ProfileSettingClassification.Portable,
            ["App.DeveloperMode"] = ProfileSettingClassification.Portable,
            ["Editor.AutoSave"] = ProfileSettingClassification.Portable,
            ["Editor.SlashPreviews"] = ProfileSettingClassification.Portable,
            ["Editor.Width"] = ProfileSettingClassification.Portable,
            ["Editor.EquationAlign"] = ProfileSettingClassification.Portable,
            ["Notes.TagColours"] = ProfileSettingClassification.Portable,
            ["Notes.PdfHeaders"] = ProfileSettingClassification.Portable,
            ["Proofing.Enabled"] = ProfileSettingClassification.Portable,
            ["Proofing.Language"] = ProfileSettingClassification.Portable,
            ["Proofing.Languages"] = ProfileSettingClassification.Portable,
            ["Proofing.NoteLanguages"] = ProfileSettingClassification.Portable,
            ["Proofing.NoteIgnores"] = ProfileSettingClassification.Portable,
            ["Proofing.PersonalWords"] = ProfileSettingClassification.Portable,
            ["Editor.SpellCheckLanguages"] = ProfileSettingClassification.Portable,
            ["Editor.SpellCheckCustomWordsByLanguage"] = ProfileSettingClassification.Portable,
            ["Markdown.BlockSpacing"] = ProfileSettingClassification.Portable,
            ["Markdown.LineHeight"] = ProfileSettingClassification.Portable,
            ["Markdown.LetterSpacing"] = ProfileSettingClassification.Portable,
            ["Markdown.FontSize"] = ProfileSettingClassification.Portable,
            ["Markdown.CodeFontSize"] = ProfileSettingClassification.Portable,
            ["Markdown.MathFontSize"] = ProfileSettingClassification.Portable,
            ["Markdown.RenderMath"] = ProfileSettingClassification.Portable,
            ["Mindmap.MinimapVisibility"] = ProfileSettingClassification.Portable,
            ["Mindmap.ToolbarEdge"] = ProfileSettingClassification.Portable,
            ["Mindmap.ToolNodeStyle"] = ProfileSettingClassification.Portable,
            ["Mindmap.ToolConnector"] = ProfileSettingClassification.Portable,
            ["Mindmap.GridType"] = ProfileSettingClassification.Portable,
            ["Mindmap.GridSize"] = ProfileSettingClassification.Portable,
            ["Mindmap.GridDotSize"] = ProfileSettingClassification.Portable,
            ["Mindmap.GridOpacity"] = ProfileSettingClassification.Portable,
            ["Collection.Id"] = ProfileSettingClassification.Portable,
            ["overview_layout_v2"] = ProfileSettingClassification.Portable,
            ["overview_dashboard_layout"] = ProfileSettingClassification.Portable,
            ["Flashcards.DayStartHour"] = ProfileSettingClassification.Portable,
            ["Flashcards.SharedLimit.Enabled"] = ProfileSettingClassification.Portable,
            ["Flashcards.SharedLimit.NewPerDay"] = ProfileSettingClassification.Portable,
            ["Flashcards.SharedLimit.ReviewsPerDay"] = ProfileSettingClassification.Portable,
            ["Updates.AutoCheck"] = ProfileSettingClassification.Portable,
            ["Updates.ShowWhatsNew"] = ProfileSettingClassification.Portable,
            ["Updates.Channel"] = ProfileSettingClassification.Portable,

            // Old backups hold these keys and count them in their declared settings. New backups leave them out.
            ["AI.EnableAssistant"] = ProfileSettingClassification.Retired,
            ["AI.Provider.Mode"] = ProfileSettingClassification.Retired,
            ["AI.OpenRouter.AssistantModel"] = ProfileSettingClassification.Retired,
            ["AI.OpenRouter.UtilityModel"] = ProfileSettingClassification.Retired,
            ["AI.AgentMode"] = ProfileSettingClassification.Retired,
            ["AI.WebSearch.Enabled"] = ProfileSettingClassification.Retired,
            ["AI.WebSearch.Provider"] = ProfileSettingClassification.Retired,
            ["AI.WebSearch.SearxngUrl"] = ProfileSettingClassification.Retired,
            ["Chat.StreamingReveal"] = ProfileSettingClassification.Retired,
            ["chat_module_history"] = ProfileSettingClassification.Retired,
            ["AI.OpenRouter.ApiKey"] = ProfileSettingClassification.Retired,
            ["AI.WebSearch.BraveApiKey"] = ProfileSettingClassification.Retired,

            ["notes_sid_migration"] = ProfileSettingClassification.Derived,
            ["notes_rows_copy"] = ProfileSettingClassification.Derived,
            // Old backups still hold the blob and declare it in their counts. New ones leave it out.
            ["flashcards.state.v2"] = ProfileSettingClassification.Retired,
            ["flashcards.state.v2.migrated-backup"] = ProfileSettingClassification.Derived,
            ["flashcards.state.v2.skipped"] = ProfileSettingClassification.Derived,
            ["flashcards.factless-card-repair"] = ProfileSettingClassification.Derived,
            ["App.DeveloperModeGateUnlocked"] = ProfileSettingClassification.Derived,
            ["App.BetaNoticeSeenVersion"] = ProfileSettingClassification.Derived,
            ["App.WhatsNewSeenVersion"] = ProfileSettingClassification.Derived,
            ["Onboarding.Completed"] = ProfileSettingClassification.Derived,
            ["Updates.RemindAtUtc"] = ProfileSettingClassification.Derived,
            ["Updates.SnoozeLaunchesRemaining"] = ProfileSettingClassification.Derived,
            ["Updates.SkippedVersion"] = ProfileSettingClassification.Derived,
            ["Updates.LastCheckedUtc"] = ProfileSettingClassification.Derived,
            ["Updates.PromptCountByVersion"] = ProfileSettingClassification.Derived,
            ["Updates.PendingOfferJson"] = ProfileSettingClassification.Derived,
            ["Updates.PendingPostUpdateToastVersion"] = ProfileSettingClassification.Derived,

            ["App.LaunchAtStartup"] = ProfileSettingClassification.MachineSpecific,
            ["App.PerformanceDiagnostics"] = ProfileSettingClassification.MachineSpecific,
            ["Notes.HeightCache"] = ProfileSettingClassification.MachineSpecific,
            ["Notes.Windowing"] = ProfileSettingClassification.MachineSpecific,
            ["App.ExportFolders"] = ProfileSettingClassification.MachineSpecific,
            ["App.LegacyInstallWarningShown"] = ProfileSettingClassification.MachineSpecific,
            [NoteCommitStore.DatabasesRepairNeededKey] = ProfileSettingClassification.MachineSpecific,
        };

    public static ProfileSettingClassification Classify(string key)
    {
        if (Exact.TryGetValue(key, out var classification))
            return classification;

        if (key is "notes_index" or "note_folders_index" or "notes_trash" or "note_folders_trash")
            return ProfileSettingClassification.Portable;

        if (key.StartsWith("note_", StringComparison.Ordinal) ||
            key.StartsWith("note_folder_", StringComparison.Ordinal))
        {
            return ProfileSettingClassification.Portable;
        }

        return ProfileSettingClassification.MachineSpecific;
    }

    public static IReadOnlyDictionary<string, ProfileSettingClassification> All => Exact;
}
