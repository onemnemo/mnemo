namespace Mnemo.Core.Services;

/// <summary>Widgets never see the DI container. Extension widgets stay sandboxed to this set.</summary>
public interface IWidgetContext
{
    IStatisticsManager Statistics { get; }

    /// <summary>Resolve "today" here so the widget reads the same row as the study screen.</summary>
    IStudyDayService StudyDay { get; }

    IFlashcardLibraryService Decks { get; }

    IFlashcardStatsService Stats { get; }

    INoteService Notes { get; }

    INavigationService Navigation { get; }

    IOverlayService Overlays { get; }

    ILocalizationService Localization { get; }

    IDateDisplayService DateDisplay { get; }

    ILoggerService Logger { get; }
}
