using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record DueCountsDto(int New, int Learning, int Due, int Total)
{
    public static DueCountsDto FromModel(FlashcardDueCounts model)
        => new(model.New, model.Learning, model.Due, model.Total);
}
