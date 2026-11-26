using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>
/// Puts the one study day hour on the presets the flashcard services load. A preset still carries
/// an hour of its own, but only for older builds and old backups. Everything that works out a
/// day reads it through here so they all agree with <see cref="IStudyDayService"/>.
/// </summary>
internal static class StudyDayHour
{
    /// <summary>The hour to use, or null when there is no study day service and presets speak for themselves.</summary>
    public static async ValueTask<int?> ResolveAsync(IStudyDayService? studyDay, CancellationToken cancellationToken) =>
        studyDay is null ? null : await studyDay.GetDayStartHourAsync(cancellationToken).ConfigureAwait(false);

    public static FlashcardPreset Apply(FlashcardPreset preset, int? hour) =>
        hour is { } h && preset.NextDayStartsAtHour != h ? preset with { NextDayStartsAtHour = h } : preset;
}
