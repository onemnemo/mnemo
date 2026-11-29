using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class FlashcardAttachmentCleanupTests
{
    private static readonly string ImagesDirectory = FlashcardPackageFixture.NewImagesDirectory();

    private static readonly DateTimeOffset Now = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Deleting_a_legacy_card_with_no_material_queues_its_attachment_file()
    {
        await using var h = await OpenAsync();
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);

        var path = ManagedPath("front.png");
        var card = new Flashcard(
            Id: Guid.NewGuid().ToString("N"), DeckId: "deck-1", Type: FlashcardType.Classic,
            Front: "Q", Back: "A", Tags: [], State: FlashcardCardState.Active, IsFlagged: false,
            Attachments: [Attachment("a1", path)], CreatedAt: Now, UpdatedAt: Now);
        await h.Store.WriteAsync((conn, tx, ct) => h.Cards.InsertAsync(conn, tx, card, ct));

        await cardSvc.DeleteCardsAsync([card.Id]);

        Assert.Contains(path, await QueuedAsync(h));
    }

    [Fact]
    public async Task Deleting_the_only_card_of_its_material_removes_the_orphaned_material_and_queues_its_file()
    {
        await using var h = await OpenAsync();
        var factSvc = h.FactService;
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);

        var path = ManagedPath("shared.png");
        var saved = await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, media: MediaOn("front", "a1", path)));
        var card = saved.Cards.Single();

        await cardSvc.DeleteCardsAsync([card.Id]);

        Assert.Contains(path, await QueuedAsync(h));
        Assert.Null(await factSvc.GetFactAsync(saved.Fact.Id));
    }

    [Fact]
    public async Task Deleting_one_sibling_card_leaves_the_file_the_other_sibling_still_needs()
    {
        await using var h = await OpenAsync();
        var factSvc = h.FactService;
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);

        var path = ManagedPath("shared.png");
        var saved = await factSvc.SaveFactAsync(Draft(FlashcardCardType.ClozeId, new()
        {
            ["text"] = "{{c1::A}} and {{c2::B}}",
        }, media: MediaOn("text", "a1", path)));
        Assert.Equal(2, saved.Cards.Count);

        await cardSvc.DeleteCardsAsync([saved.Cards[0].Id]);

        Assert.Empty(await QueuedAsync(h));
        Assert.NotNull(await factSvc.GetFactAsync(saved.Fact.Id));

        await cardSvc.DeleteCardsAsync([saved.Cards[1].Id]);

        Assert.Contains(path, await QueuedAsync(h));
        Assert.Null(await factSvc.GetFactAsync(saved.Fact.Id));
    }

    [Fact]
    public async Task Deleting_material_queues_its_media_files()
    {
        await using var h = await OpenAsync();
        var factSvc = h.FactService;

        var path = ManagedPath("front.png");
        var saved = await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, media: MediaOn("front", "a1", path)));

        await factSvc.DeleteFactsAsync([saved.Fact.Id]);

        Assert.Contains(path, await QueuedAsync(h));
        Assert.Null(await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, saved.Cards.Single().Id, ct)));
    }

    [Fact]
    public async Task Saving_material_again_queues_the_dropped_attachment_and_keeps_the_one_still_there()
    {
        await using var h = await OpenAsync();
        var factSvc = h.FactService;

        var kept = ManagedPath("kept.png");
        var dropped = ManagedPath("dropped.png");
        var first = await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, media: new Dictionary<string, IReadOnlyList<FlashcardAttachment>>
        {
            ["front"] = [Attachment("a1", kept), Attachment("a2", dropped)],
        }));

        await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, id: first.Fact.Id, media: MediaOn("front", "a1", kept)));

        var queued = await QueuedAsync(h);
        Assert.Contains(dropped, queued);
        Assert.DoesNotContain(kept, queued);
    }

    [Fact]
    public async Task Deleting_a_deck_queues_freeform_card_files_and_files_of_material_left_with_no_cards_anywhere()
    {
        await using var h = await OpenAsync();
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var factSvc = h.FactService;
        var lib = new FlashcardLibraryService(
            h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);

        var freeformPath = ManagedPath("freeform.png");
        await cardSvc.CreateCardAsync(new FlashcardCardDraft(
            "deck-1", FlashcardType.Classic, "Q", "A", [], [Attachment("f1", freeformPath)]));

        var materialPath = ManagedPath("material.png");
        await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q2",
            ["back"] = "A2",
        }, media: MediaOn("front", "m1", materialPath)));

        var deleted = await lib.DeleteDeckAsync("deck-1");

        Assert.True(deleted);
        var queued = await QueuedAsync(h);
        Assert.Contains(freeformPath, queued);
        Assert.Contains(materialPath, queued);
    }

    [Fact]
    public async Task Deleting_a_deck_keeps_material_and_its_file_when_one_of_its_cards_was_moved_elsewhere_first()
    {
        await using var h = await OpenAsync();
        await h.SeedDeckAsync("deck-2");
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var factSvc = h.FactService;
        var lib = new FlashcardLibraryService(
            h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);

        var path = ManagedPath("still-used.png");
        var saved = await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, media: MediaOn("front", "m1", path)));
        var card = saved.Cards.Single();

        await cardSvc.MoveCardsAsync([card.Id], "deck-2");
        var movedCard = await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, card.Id, ct));
        Assert.Equal("deck-2", movedCard!.DeckId);

        var deleted = await lib.DeleteDeckAsync("deck-1");

        Assert.True(deleted);
        Assert.DoesNotContain(path, await QueuedAsync(h));
        Assert.NotNull(await h.Store.ReadAsync((conn, ct) => h.Cards.GetAsync(conn, card.Id, ct)));

        var survivor = await factSvc.GetFactAsync(saved.Fact.Id);
        Assert.NotNull(survivor);
        Assert.Equal("deck-2", survivor!.DeckId);
    }

    [Fact]
    public async Task Deleting_a_deck_takes_material_whose_only_card_had_been_moved_into_it()
    {
        await using var h = await OpenAsync();
        await h.SeedDeckAsync("deck-2");
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);
        var factSvc = h.FactService;
        var lib = new FlashcardLibraryService(
            h.Store, h.Folders, h.Decks, h.Cards, h.Facts, h.Schedules, h.Reviews, h.DailyStats, h.Presets, h.Clock);

        var path = ManagedPath("moved-in.png");
        var saved = await factSvc.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }, media: MediaOn("front", "m1", path)));

        await cardSvc.MoveCardsAsync([saved.Cards.Single().Id], "deck-2");

        Assert.True(await lib.DeleteDeckAsync("deck-2"));

        Assert.Null(await factSvc.GetFactAsync(saved.Fact.Id));
        Assert.Contains(path, await QueuedAsync(h));
    }

    [Fact]
    public async Task Editing_a_card_to_drop_one_of_two_uses_of_a_picture_queues_it_but_keeps_it_referenced()
    {
        await using var h = await OpenAsync();
        var cardSvc = new FlashcardCardService(h.Store, h.Cards, h.Schedules, h.Facts, h.Clock);

        var path = ManagedPath("twice.png");
        var card = new Flashcard(
            Id: Guid.NewGuid().ToString("N"), DeckId: "deck-1", Type: FlashcardType.Classic,
            Front: "Q", Back: "A", Tags: [], State: FlashcardCardState.Active, IsFlagged: false,
            Attachments: [Attachment("a1", path), Attachment("a2", path)], CreatedAt: Now, UpdatedAt: Now);
        await h.Store.WriteAsync((conn, tx, ct) => h.Cards.InsertAsync(conn, tx, card, ct));

        await cardSvc.UpdateCardAsync(card with { Attachments = [Attachment("a2", path)] });

        Assert.Contains(path, await QueuedAsync(h));
        var referenced = await FlashcardAssetReferences.CollectReferencedPathsAsync(h.Store);
        Assert.True(FlashcardAssetReferences.Contains(referenced, path), "the kept attachment still names the file");
    }

    [Fact]
    public async Task A_card_whose_attachments_cannot_be_read_stops_the_reference_read()
    {
        await using var h = await OpenAsync();
        var card = new Flashcard(
            Id: Guid.NewGuid().ToString("N"), DeckId: "deck-1", Type: FlashcardType.Classic,
            Front: "Q", Back: "A", Tags: [], State: FlashcardCardState.Active, IsFlagged: false,
            Attachments: [], CreatedAt: Now, UpdatedAt: Now);
        await h.Store.WriteAsync((conn, tx, ct) => h.Cards.InsertAsync(conn, tx, card, ct));
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardCards SET AttachmentsJson = '[{broken' WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", card.Id);
            await cmd.ExecuteNonQueryAsync(ct);
        });

        await Assert.ThrowsAnyAsync<JsonException>(() => FlashcardAssetReferences.CollectReferencedPathsAsync(h.Store));
    }

    [Fact]
    public async Task Material_whose_media_cannot_be_read_stops_the_reference_read()
    {
        await using var h = await OpenAsync();
        var saved = await h.FactService.SaveFactAsync(Draft(FlashcardCardType.BasicId, new()
        {
            ["front"] = "Q",
            ["back"] = "A",
        }));
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE FlashcardFacts SET MediaJson = '{broken' WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", saved.Fact.Id);
            await cmd.ExecuteNonQueryAsync(ct);
        });

        await Assert.ThrowsAnyAsync<JsonException>(() => FlashcardAssetReferences.CollectReferencedPathsAsync(h.Store));
    }

    private static async Task<FlashcardStoreHarness> OpenAsync()
    {
        var harness = new FlashcardStoreHarness(Now);
        await harness.SeedDeckAsync();
        return harness;
    }

    private static Task<List<string>> QueuedAsync(FlashcardStoreHarness harness) =>
        harness.Store.ReadAsync(async (conn, ct) =>
        {
            var paths = new List<string>();

            await using var exists = conn.CreateCommand();
            exists.CommandText = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'AssetCleanupJobs';";
            if (await exists.ExecuteScalarAsync(ct) is null)
                return paths;

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT Path FROM AssetCleanupJobs WHERE Owner = $owner;";
            cmd.Parameters.AddWithValue("$owner", FlashcardAssetReferences.AssetOwner);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                paths.Add(reader.GetString(0));

            return paths;
        });

    private static string ManagedPath(string name) =>
        Path.Combine(ImagesDirectory, $"{Guid.NewGuid():N}-{name}");

    private static FlashcardAttachment Attachment(string id, string path) =>
        new(id, FlashcardAttachment.FrontSide, path, Path.GetFileName(path), 100);

    private static IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>> MediaOn(string fieldId, string attachmentId, string path) =>
        new Dictionary<string, IReadOnlyList<FlashcardAttachment>> { [fieldId] = [Attachment(attachmentId, path)] };

    private static FlashcardFactDraft Draft(
        string typeId,
        Dictionary<string, string> values,
        string? id = null,
        string deckId = "deck-1",
        IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>>? media = null) =>
        new(id, deckId, typeId, values, media ?? new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(), []);
}
