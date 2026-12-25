using Mnemo.Infrastructure.Services.Flashcards;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>The checks reviews and events in a package share. A value that does not fit is dropped.</summary>
internal static class FlashcardPackageFields
{
    /// <summary>32 lowercase hex characters. Every review and event id has this form.</summary>
    internal static bool IsUid(string? uid)
    {
        if (uid is not { Length: 32 })
            return false;
        foreach (var c in uid)
        {
            if (c is not ((>= '0' and <= '9') or (>= 'a' and <= 'f')))
                return false;
        }

        return true;
    }

    internal static string? ZoneId(string? zone) =>
        zone is { Length: > 0 and <= FlashcardSchedulingParams.MaxZoneIdLength } ? zone : null;

    internal static int? OffsetMinutes(int? offset) =>
        offset is >= -FlashcardSchedulingParams.MaxOffsetMinutes and <= FlashcardSchedulingParams.MaxOffsetMinutes ? offset : null;
}
