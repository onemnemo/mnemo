using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>An existing row is never overwritten.</summary>
internal static class FlashcardOcclusionTypeSeed
{
    public static Task ApplyAsync(FlashcardMigrationContext context) =>
        FlashcardFactBackfill.SeedCardTypesAsync(
            context,
            FlashcardCardType.CreateBuiltIns(context.Time.GetUtcNow())
                .Where(type => type.Id == FlashcardCardType.OcclusionId));
}
