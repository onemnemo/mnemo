using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Enums cross as explicit lowercase tokens. Reordering a member cannot change the API.</summary>
public static class FlashcardWire
{
    public static string Type(FlashcardType value) => value switch
    {
        FlashcardType.Cloze => "cloze",
        FlashcardType.Occlusion => "occlusion",
        _ => "classic",
    };

    public static FlashcardType ParseType(string? value) => value?.ToLowerInvariant() switch
    {
        "cloze" => FlashcardType.Cloze,
        "occlusion" => FlashcardType.Occlusion,
        _ => FlashcardType.Classic,
    };

    /// <summary>ParseType reads an unknown token as Classic and would turn a stale filter into a silent restriction.</summary>
    public static FlashcardType? ParseTypeOrNull(string? value) => value?.ToLowerInvariant() switch
    {
        "classic" => FlashcardType.Classic,
        "cloze" => FlashcardType.Cloze,
        "occlusion" => FlashcardType.Occlusion,
        _ => null,
    };

    public static string CardState(FlashcardCardState value) => value switch
    {
        FlashcardCardState.Suspended => "suspended",
        _ => "active",
    };

    public static string FsrsState(FlashcardFsrsState value) => value switch
    {
        FlashcardFsrsState.Learning => "learning",
        FlashcardFsrsState.Review => "review",
        FlashcardFsrsState.Relearning => "relearning",
        _ => "new",
    };

    public static string SessionMode(FlashcardSessionMode value) => value switch
    {
        FlashcardSessionMode.Cram => "cram",
        FlashcardSessionMode.Test => "test",
        _ => "review",
    };

    public static string SessionScope(FlashcardSessionScope value) => value switch
    {
        FlashcardSessionScope.All => "all",
        _ => "due",
    };

    public static string LeechAction(FlashcardLeechAction value) => value switch
    {
        FlashcardLeechAction.None => "none",
        FlashcardLeechAction.Suspend => "suspend",
        _ => "tag",
    };

    /// <summary>Strict because a typo here would otherwise become a disabled setting.</summary>
    public static bool TryParseLeechAction(string? value, out FlashcardLeechAction action)
    {
        switch (value?.ToLowerInvariant())
        {
            case "none":
                action = FlashcardLeechAction.None;
                return true;
            case "tag":
                action = FlashcardLeechAction.Tag;
                return true;
            case "suspend":
                action = FlashcardLeechAction.Suspend;
                return true;
            default:
                action = FlashcardLeechAction.Tag;
                return false;
        }
    }

    public static string AutoReveal(FlashcardAutoReveal value) => value switch
    {
        FlashcardAutoReveal.FiveSeconds => "five-seconds",
        FlashcardAutoReveal.TenSeconds => "ten-seconds",
        _ => "off",
    };

    /// <summary>Strict because a fallback would save a setting nobody chose.</summary>
    public static bool TryParseAutoReveal(string? value, out FlashcardAutoReveal autoReveal)
    {
        switch (value?.ToLowerInvariant())
        {
            case "off": autoReveal = FlashcardAutoReveal.Off; return true;
            case "five-seconds": autoReveal = FlashcardAutoReveal.FiveSeconds; return true;
            case "ten-seconds": autoReveal = FlashcardAutoReveal.TenSeconds; return true;
            default: autoReveal = FlashcardAutoReveal.Off; return false;
        }
    }

    /// <summary>FSRS is the only algorithm. This is read only for now.</summary>
    public static string SchedulingAlgorithm(FlashcardSchedulingAlgorithm value) => value switch
    {
        _ => "fsrs",
    };

    /// <summary>Strict because a default would start a review for a client that asked for a cram.</summary>
    public static bool TryParseSessionMode(string? value, out FlashcardSessionMode mode)
    {
        switch (value?.ToLowerInvariant())
        {
            case "review": mode = FlashcardSessionMode.Review; return true;
            case "cram": mode = FlashcardSessionMode.Cram; return true;
            case "test": mode = FlashcardSessionMode.Test; return true;
            default: mode = FlashcardSessionMode.Review; return false;
        }
    }

    public static FlashcardSessionScope ParseSessionScope(string? value) =>
        string.Equals(value, "all", StringComparison.OrdinalIgnoreCase)
            ? FlashcardSessionScope.All
            : FlashcardSessionScope.Due;

    /// <summary>Strict because a mis-parsed grade rewrites a schedule.</summary>
    public static bool TryParseGrade(string? value, out FlashcardReviewGrade grade)
    {
        switch (value?.ToLowerInvariant())
        {
            case "again": grade = FlashcardReviewGrade.Again; return true;
            case "hard": grade = FlashcardReviewGrade.Hard; return true;
            case "good": grade = FlashcardReviewGrade.Good; return true;
            case "easy": grade = FlashcardReviewGrade.Easy; return true;
            default: grade = FlashcardReviewGrade.Good; return false;
        }
    }

    /// <summary>Strict because a placement rewrites a deck's new queue.</summary>
    public static bool TryParseQueuePlacement(string? value, out FlashcardQueuePlacement placement)
    {
        switch (value?.ToLowerInvariant())
        {
            case "start": placement = FlashcardQueuePlacement.Start; return true;
            case "end": placement = FlashcardQueuePlacement.End; return true;
            case "at": placement = FlashcardQueuePlacement.At; return true;
            default: placement = FlashcardQueuePlacement.Start; return false;
        }
    }

    // Unrecognized filter and sort tokens fall back to the default so a stale bookmark still renders.
    public static FlashcardCardStateFilter ParseStateFilter(string? value) => value?.ToLowerInvariant() switch
    {
        "due" => FlashcardCardStateFilter.Due,
        "new" => FlashcardCardStateFilter.New,
        "learning" => FlashcardCardStateFilter.Learning,
        "suspended" => FlashcardCardStateFilter.Suspended,
        "flagged" => FlashcardCardStateFilter.Flagged,
        _ => FlashcardCardStateFilter.All,
    };

    public static FlashcardCardSort ParseSort(string? value) => value?.ToLowerInvariant() switch
    {
        "front" => FlashcardCardSort.Front,
        "type" => FlashcardCardSort.Type,
        "reps" => FlashcardCardSort.Reps,
        "lapses" => FlashcardCardSort.Lapses,
        "created" => FlashcardCardSort.Created,
        _ => FlashcardCardSort.Due,
    };
}
