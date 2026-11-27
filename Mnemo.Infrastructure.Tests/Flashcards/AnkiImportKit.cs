using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Builds a small package, imports it into a throwaway collection and hands back what landed.</summary>
internal static class AnkiImportKit
{
    internal sealed record Run(
        ImportExportResult Result,
        IReadOnlyList<Flashcard> Cards,
        IReadOnlyDictionary<string, FlashcardFact> Facts,
        string ImagesDirectory);

    internal static async Task<Run> ImportAsync(
        IReadOnlyList<AnkiFixtureCard> notes,
        IReadOnlyDictionary<string, byte[]>? media = null,
        AnkiFixtureLayout layout = AnkiFixtureLayout.Legacy,
        string? renameExtension = null,
        string? exportPath = null)
    {
        var package = await AnkiPackageFixture.WriteAsync(layout, notes, media ?? new Dictionary<string, byte[]>());
        if (renameExtension is not null)
        {
            var renamed = Path.ChangeExtension(package, renameExtension);
            File.Move(package, renamed);
            package = renamed;
        }

        try
        {
            return await ImportFileAsync(package, exportPath);
        }
        finally
        {
            File.Delete(package);
        }
    }

    internal static async Task<Run> ImportFileAsync(string package, string? exportPath = null)
    {
        await using var h = new FlashcardStoreHarness();
        await h.Store.InitializeAsync();
        var library = new FlashcardLibraryService(
            h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);
        var cardService = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var images = AnkiPackageFixture.NewImagesDirectory();
        var adapter = new FlashcardsAnkiFormatAdapter(
            library, cardService, h.FactService,
            new FlashcardPresetService(h.Store, h.Presets, h.Decks, h.Clock),
            h.Clock, new FlashcardReviewHistoryService(h.Store, h.Reviews), TestImages.Store(images));

        var result = await adapter.ImportAsync(new ImportExportRequest { FilePath = package });
        var cards = new List<Flashcard>();
        foreach (var deck in await library.ListDecksAsync())
            cards.AddRange((await cardService.ListCardsAsync(new FlashcardCardQuery(deck.Id))).Items.Select(v => v.Card));

        if (exportPath is not null)
        {
            var exported = await adapter.ExportAsync(new ImportExportRequest { FilePath = exportPath });
            Assert.True(exported.Success, exported.ErrorMessage);
        }

        var facts = new Dictionary<string, FlashcardFact>(StringComparer.Ordinal);
        foreach (var factId in cards.Select(c => c.FactId).Where(id => id is not null).Distinct())
        {
            if (await h.FactService.GetFactAsync(factId!) is { } fact)
                facts[factId!] = fact;
        }

        return new Run(result, cards, facts, images);
    }

    /// <summary>A real 1x1 PNG.</summary>
    internal static byte[] Png() => Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
}
