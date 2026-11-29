using System.Collections.Generic;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Infrastructure.Modules.Overview;

/// <summary>Ids are saved in boards. A renamed widget keeps its shipped id.</summary>
public static class OverviewWidgetManifests
{
    public static WidgetManifest FlashcardStats { get; } = new()
    {
        WidgetId = "mnemo.flashcard-stats",
        TranslationNamespace = "FlashcardStats",
        Author = "Mnemo",
        Category = WidgetCategory.Statistics,
        IconUri = WidgetIconAvares.Uri("FlashcardStats"),
        SupportedSizes = [new WidgetSize(2, 1), new WidgetSize(4, 1), new WidgetSize(1, 2)],
        DefaultSize = new WidgetSize(2, 1)
    };

    public static WidgetManifest FlashcardMemory { get; } = new()
    {
        WidgetId = "mnemo.flashcard-memory",
        TranslationNamespace = "FlashcardMemory",
        Author = "Mnemo",
        Category = WidgetCategory.Statistics,
        IconUri = WidgetIconAvares.Uri("FlashcardMemory"),
        SupportedSizes = [new WidgetSize(1, 1), new WidgetSize(2, 1), new WidgetSize(2, 2)],
        DefaultSize = new WidgetSize(2, 1)
    };

    public static WidgetManifest RecentDecks { get; } = new()
    {
        WidgetId = "mnemo.recent-decks",
        TranslationNamespace = "RecentDecks",
        Author = "Mnemo",
        Category = WidgetCategory.Activity,
        IconUri = WidgetIconAvares.Uri("RecentDecks"),
        SupportedSizes = [new WidgetSize(2, 1), new WidgetSize(2, 2)],
        DefaultSize = new WidgetSize(2, 1),
        Settings =
        [
            new WidgetSettingSchema
            {
                Key = "days_to_show",
                LabelKey = "SettingDaysToShow",
                Type = WidgetSettingType.Range,
                DefaultValue = "7",
                Minimum = 1,
                Maximum = 90
            },
            new WidgetSettingSchema
            {
                Key = "sort_by",
                LabelKey = "SettingSortBy",
                Type = WidgetSettingType.Choice,
                DefaultValue = "date",
                Options =
                [
                    new WidgetSettingOption("date", "SettingSortByDate"),
                    new WidgetSettingOption("study_count", "SettingSortByStudyCount")
                ]
            },
            new WidgetSettingSchema
            {
                Key = "limit",
                LabelKey = "SettingLimit",
                Type = WidgetSettingType.Range,
                DefaultValue = "5",
                Minimum = 1,
                Maximum = 10
            }
        ]
    };

    public static WidgetManifest RecentNotes { get; } = new()
    {
        WidgetId = "mnemo.recent-notes",
        TranslationNamespace = "RecentNotes",
        Author = "Mnemo",
        Category = WidgetCategory.Activity,
        IconUri = WidgetIconAvares.Uri("RecentNotes"),
        SupportedSizes = [new WidgetSize(2, 1), new WidgetSize(2, 2), new WidgetSize(1, 2), new WidgetSize(4, 1)],
        DefaultSize = new WidgetSize(2, 2),
        Settings =
        [
            new WidgetSettingSchema
            {
                Key = "days_to_show",
                LabelKey = "SettingDaysToShow",
                Type = WidgetSettingType.Range,
                DefaultValue = "7",
                Minimum = 1,
                Maximum = 90
            },
            new WidgetSettingSchema
            {
                Key = "sort_by",
                LabelKey = "SettingSortBy",
                Type = WidgetSettingType.Choice,
                DefaultValue = "date",
                Options =
                [
                    new WidgetSettingOption("date", "SettingSortByDate"),
                    new WidgetSettingOption("modified", "SettingSortByModified")
                ]
            },
            new WidgetSettingSchema
            {
                Key = "limit",
                LabelKey = "SettingLimit",
                Type = WidgetSettingType.Range,
                DefaultValue = "5",
                Minimum = 1,
                Maximum = 10
            }
        ]
    };

    public static WidgetManifest StudyGoals { get; } = new()
    {
        WidgetId = "mnemo.study-goals",
        TranslationNamespace = "StudyGoals",
        Author = "Mnemo",
        Category = WidgetCategory.Activity,
        IconUri = WidgetIconAvares.Uri("StudyGoals"),
        SupportedSizes = [new WidgetSize(1, 2), new WidgetSize(2, 1), new WidgetSize(2, 2), new WidgetSize(1, 1), new WidgetSize(4, 1)],
        DefaultSize = new WidgetSize(1, 2),
        Settings =
        [
            new WidgetSettingSchema
            {
                Key = "goal_type",
                LabelKey = "SettingGoalType",
                Type = WidgetSettingType.Choice,
                DefaultValue = "daily",
                Options =
                [
                    new WidgetSettingOption("daily", "SettingGoalTypeDaily"),
                    new WidgetSettingOption("weekly", "SettingGoalTypeWeekly")
                ]
            },
            new WidgetSettingSchema
            {
                Key = "metric",
                LabelKey = "SettingMetric",
                Type = WidgetSettingType.Choice,
                DefaultValue = "cards",
                Options =
                [
                    new WidgetSettingOption("cards", "SettingMetricCards"),
                    new WidgetSettingOption("minutes", "SettingMetricMinutes")
                ]
            },
            new WidgetSettingSchema
            {
                Key = "target_cards",
                LabelKey = "SettingTargetCards",
                Type = WidgetSettingType.Range,
                DefaultValue = "50",
                Minimum = 5,
                Maximum = 500,
                Step = 5
            },
            new WidgetSettingSchema
            {
                Key = "target_sessions",
                LabelKey = "SettingTargetSessions",
                Type = WidgetSettingType.Range,
                DefaultValue = "3",
                Minimum = 1,
                Maximum = 20
            },
            new WidgetSettingSchema
            {
                Key = "target_minutes",
                LabelKey = "SettingTargetMinutes",
                Type = WidgetSettingType.Range,
                DefaultValue = "30",
                Minimum = 5,
                Maximum = 480,
                Step = 5
            }
        ]
    };

    public static WidgetManifest UsageSummary { get; } = new()
    {
        WidgetId = "mnemo.usage-summary",
        TranslationNamespace = "UsageSummary",
        Author = "Mnemo",
        Category = WidgetCategory.Statistics,
        IconUri = WidgetIconAvares.Uri("UsageSummary"),
        SupportedSizes = [new WidgetSize(1, 2), new WidgetSize(2, 1), new WidgetSize(2, 2)],
        DefaultSize = new WidgetSize(1, 2),
        Settings =
        [
            new WidgetSettingSchema
            {
                Key = "period_days",
                LabelKey = "SettingPeriod",
                Type = WidgetSettingType.Choice,
                DefaultValue = "7",
                Options =
                [
                    new WidgetSettingOption("7", "SettingPeriod7"),
                    new WidgetSettingOption("14", "SettingPeriod14"),
                    new WidgetSettingOption("30", "SettingPeriod30"),
                    new WidgetSettingOption("90", "SettingPeriod90")
                ]
            },
            new WidgetSettingSchema
            {
                Key = "metric",
                LabelKey = "SettingMetric",
                Type = WidgetSettingType.Choice,
                DefaultValue = "review_count",
                Options =
                [
                    new WidgetSettingOption("review_count", "SettingMetricReviews"),
                    new WidgetSettingOption("time_spent", "SettingMetricTime")
                ]
            }
        ]
    };

    public static IReadOnlyList<WidgetManifest> All { get; } =
    [
        FlashcardStats,
        FlashcardMemory,
        RecentDecks,
        RecentNotes,
        StudyGoals,
        UsageSummary
    ];
}
