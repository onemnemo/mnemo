using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed partial class FlashcardTrashTests
{
    [Theory]
    [InlineData(FlashcardFactTrashSource.TrashKind)]
    [InlineData(FlashcardDeckTrashSource.TrashKind)]
    public async Task Purging_the_last_card_preserves_separately_trashed_material_and_its_media(string kind)
    {
        await using var h = await OpenAsync();
        var image = ManagedPath("diagram.png");
        var saved = await SaveMaterialAsync(h, "Original question", "Original answer", image);
        var card = Assert.Single((await h.Trash.DeleteAsync([
            new TrashDeleteRequest(FlashcardCardTrashSource.TrashKind, Assert.Single(saved.Cards).Id),
        ])).Entries);
        var item = kind == FlashcardFactTrashSource.TrashKind ? saved.Fact.Id : saved.Fact.DeckId;
        var material = Assert.Single((await h.Trash.DeleteAsync([new TrashDeleteRequest(kind, item)])).Entries);

        Assert.True((await h.Trash.PurgeAsync(card.Id)).Purged);
        await h.Trash.ReconcileAsync();

        Assert.Equal(material.Id, Assert.Single(await h.HeldAsync()).Id);
        Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(await h.Trash.RestoreAsync([material.Id])).Outcome);
        var restored = await h.FactService.GetFactAsync(saved.Fact.Id);
        Assert.NotNull(restored);
        Assert.Equal("Original question", restored.Values["front"]);
        Assert.Equal("Original answer", restored.Values["back"]);
        Assert.Equal(image, Assert.Single(restored.Media["front"]).FilePath);
        Assert.Empty(await h.HeldAsync());
    }

    [Theory]
    [InlineData(FlashcardCardTrashSource.TrashKind, null)]
    [InlineData(FlashcardDeckTrashSource.TrashKind, null)]
    [InlineData(LibraryFolderTrashSource.TrashKind, null)]
    [InlineData(FlashcardCardTrashSource.TrashKind, FlashcardDeckTrashSource.TrashKind)]
    [InlineData(FlashcardDeckTrashSource.TrashKind, LibraryFolderTrashSource.TrashKind)]
    [InlineData(LibraryFolderTrashSource.TrashKind, FlashcardDeckTrashSource.TrashKind)]
    public async Task An_independent_material_deletion_keeps_its_entry_and_cards_until_explicitly_restored(
        string kind, string? homeKind)
    {
        await using var h = await OpenAsync();
        var saved = await SaveMaterialAsync(h, "{{c1::one}} and {{c2::two}}", null, typeId: FlashcardCardType.ClozeId);
        var first = saved.Cards[0].Id;
        var sibling = saved.Cards[1].Id;
        var schedule = await ScheduleOfAsync(h, first);
        Assert.NotNull(schedule);
        var item = first;
        if (kind != FlashcardCardTrashSource.TrashKind)
        {
            item = await h.SeedDeckAsync("deck-2");
            await Cards(h).MoveCardsAsync([first], item);
            if (kind == LibraryFolderTrashSource.TrashKind)
            {
                await SeedFolderAsync(h, "folder", null);
                await MoveDeckAsync(h, item, "folder");
                item = "folder";
            }
        }

        var home = "deck-1";
        if (homeKind == LibraryFolderTrashSource.TrashKind)
        {
            await SeedFolderAsync(h, "home-folder", null);
            await MoveDeckAsync(h, home, "home-folder");
            home = "home-folder";
        }

        var earlier = Assert.Single((await h.Trash.DeleteAsync([new TrashDeleteRequest(kind, item)])).Entries);
        var material = Assert.Single((await h.Trash.DeleteAsync([
            new TrashDeleteRequest(FlashcardFactTrashSource.TrashKind, saved.Fact.Id),
        ])).Entries);

        var container = homeKind is null ? null : Assert.Single((await h.Trash.DeleteAsync([
            new TrashDeleteRequest(homeKind, home),
        ])).Entries);

        var attempt = Assert.Single(await h.Trash.RestoreAsync([earlier.Id]));
        await h.Trash.ReconcileAsync();

        var held = await h.HeldAsync();
        Assert.Contains(held, entry => entry.Id == material.Id);
        Assert.Contains(held, entry => entry.Id == earlier.Id);
        Assert.Equal(TrashRestoreOutcome.BlockedByContainer, attempt.Outcome);
        Assert.Null(await h.FactService.GetFactAsync(saved.Fact.Id));
        Assert.Null(await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, sibling, ct)));

        if (container is not null)
        {
            Assert.Equal(TrashRestoreOutcome.BlockedByContainer, Assert.Single(await h.Trash.RestoreAsync([material.Id])).Outcome);
            Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(await h.Trash.RestoreAsync([container.Id])).Outcome);
            Assert.Equal(TrashRestoreOutcome.BlockedByContainer, Assert.Single(await h.Trash.RestoreAsync([earlier.Id])).Outcome);
        }

        Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(await h.Trash.RestoreAsync([material.Id])).Outcome);
        Assert.NotNull(await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, sibling, ct)));
        Assert.Null(await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, first, ct)));
        Assert.Equal(TrashRestoreOutcome.Restored, Assert.Single(await h.Trash.RestoreAsync([earlier.Id])).Outcome);
        Assert.Equal(schedule, await ScheduleOfAsync(h, first));
        Assert.Equal(saved.Fact.Id, (await h.FactService.GetFactForCardAsync(first))?.Id);
        Assert.Empty(await h.HeldAsync());
    }
}
