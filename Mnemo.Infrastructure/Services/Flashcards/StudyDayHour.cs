using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>Presets keep an hour of their own only for older builds and backups.</summary>
internal static class StudyDayHour
{
    public static async ValueTask<int?> ResolveAsync(IStudyDayService? studyDay, CancellationToken cancellationToken) =>
        studyDay is null ? null : await studyDay.GetDayStartHourAsync(cancellationToken).ConfigureAwait(false);

    public static FlashcardPreset Apply(FlashcardPreset preset, int? hour) =>
        hour is { } h && preset.NextDayStartsAtHour != h ? preset with { NextDayStartsAtHour = h } : preset;
}
