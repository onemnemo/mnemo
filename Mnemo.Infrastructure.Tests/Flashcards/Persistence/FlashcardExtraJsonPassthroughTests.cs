using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

/// <summary>
/// A field a newer build stored on a row has to survive this build editing that row.
/// </summary>
public sealed class FlashcardExtraJsonPassthroughTests
{
    private const string Extra = """{"futureField":{"n":1,"tags":["a","b"]}}""";

    private static readonly DateTimeOffset Now = new(2026, 10, 13, 9, 0, 0, TimeSpan.Zero);

    public static IEnumerable<object[]> Shapes() =>
    [
        ["FlashcardPresets"],
        ["FlashcardDecks"],
        ["FlashcardCardTypes"],
        ["FlashcardFacts"],
        ["FlashcardCards"],
        ["FlashcardScheduling"],
    ];

    [Theory]
    [MemberData(nameof(Shapes))]
    public async Task An_unknown_field_survives_editing_the_row_through_its_repository(string table)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_fc_extra_{Guid.NewGuid():N}.db");
        try
        {
            await using var store = new FlashcardStore(new TestLogger(), path);
            await store.InitializeAsync();
            await store.WriteAsync(async (conn, tx, ct) =>
            {
                await new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Now), ct);
                await new DeckRepository().UpsertAsync(conn, tx, Deck("Deck"), ct);
                await new FactRepository().UpsertAsync(conn, tx, Fact("one"), ct);
                await new CardRepository().InsertAsync(conn, tx, Card("Q"), ct);
                await new ScheduleRepository().UpsertAsync(conn, tx, FlashcardSchedule.NewFor("card-1", Now), ct);
            });

            var idColumn = table == "FlashcardScheduling" ? "CardId" : "Id";
            var rowId = table switch
            {
                "FlashcardPresets" => FlashcardPreset.StandardPresetId,
                "FlashcardDecks" => "deck-1",
                "FlashcardCardTypes" => FlashcardCardType.BasicId,
                "FlashcardFacts" => "fact-1",
                _ => "card-1",
            };
            await store.WriteAsync(async (conn, tx, ct) =>
            {
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = $"UPDATE {table} SET ExtraJson = $extra WHERE {idColumn} = $id;";
                cmd.Parameters.AddWithValue("$extra", Extra);
                cmd.Parameters.AddWithValue("$id", rowId);
                Assert.Equal(1, await cmd.ExecuteNonQueryAsync(ct));
            });

            await store.WriteAsync(async (conn, tx, ct) =>
            {
                switch (table)
                {
                    case "FlashcardPresets":
                        await new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Now) with { NewPerDay = 31 }, ct);
                        break;
                    case "FlashcardDecks":
                        await new DeckRepository().UpsertAsync(conn, tx, Deck("Renamed"), ct);
                        break;
                    case "FlashcardCardTypes":
                        var type = await new CardTypeRepository().GetAsync(conn, FlashcardCardType.BasicId, ct);
                        await new CardTypeRepository().UpsertAsync(conn, tx, type! with { Name = "Renamed" }, ct);
                        break;
                    case "FlashcardFacts":
                        await new FactRepository().UpsertAsync(conn, tx, Fact("two"), ct);
                        break;
                    case "FlashcardCards":
                        await new CardRepository().UpdateAsync(conn, tx, Card("Edited"), ct);
                        break;
                    default:
                        await new ScheduleRepository().UpsertAsync(conn, tx, FlashcardSchedule.NewFor("card-1", Now) with { Reps = 4 }, ct);
                        break;
                }
            });

            Assert.Equal(Extra, await ReadExtraAsync(store, table, idColumn, rowId));
            await AssertEditLandedAsync(store, table);
        }
        finally
        {
            Delete(path);
        }
    }

    [Fact]
    public async Task An_unknown_field_survives_the_deck_moving_through_the_trash_columns()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_fc_extra_{Guid.NewGuid():N}.db");
        try
        {
            await using var store = new FlashcardStore(new TestLogger(), path);
            await store.InitializeAsync();
            await store.WriteAsync(async (conn, tx, ct) =>
            {
                await new PresetRepository().UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(Now), ct);
                await new DeckRepository().UpsertAsync(conn, tx, Deck("Deck"), ct);
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = "UPDATE FlashcardDecks SET ExtraJson = $extra WHERE Id = 'deck-1';";
                cmd.Parameters.AddWithValue("$extra", Extra);
                await cmd.ExecuteNonQueryAsync(ct);
                await new DeckRepository().MoveAsync(conn, tx, "deck-1", null, 3, Now, ct);
                await new DeckRepository().SetPresetAsync(conn, tx, "deck-1", FlashcardPreset.StandardPresetId, Now, ct);
                await new DeckRepository().SetLastStudiedAsync(conn, tx, "deck-1", Now, ct);
            });

            Assert.Equal(Extra, await ReadExtraAsync(store, "FlashcardDecks", "Id", "deck-1"));
        }
        finally
        {
            Delete(path);
        }
    }

    private static FlashcardDeckHeader Deck(string name) => new(
        "deck-1", null, FlashcardPreset.StandardPresetId, name, null, Array.Empty<string>(), 0, null, null, Now, Now);

    private static FlashcardFact Fact(string value) => new(
        "fact-1", "deck-1", FlashcardCardType.BasicId,
        new Dictionary<string, string> { ["front"] = value },
        new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(),
        Array.Empty<string>(), false, null, Now, Now);

    private static Flashcard Card(string front) => new(
        "card-1", "deck-1", FlashcardType.Classic, front, "A", Array.Empty<string>(),
        FlashcardCardState.Active, false, Array.Empty<FlashcardAttachment>(), null, null, null, Now, Now);

    private static async Task AssertEditLandedAsync(FlashcardStore store, string table)
    {
        switch (table)
        {
            case "FlashcardPresets":
                Assert.Equal(31, (await store.ReadAsync((c, ct) => new PresetRepository().GetAsync(c, FlashcardPreset.StandardPresetId, ct)))!.NewPerDay);
                break;
            case "FlashcardDecks":
                Assert.Equal("Renamed", (await store.ReadAsync((c, ct) => new DeckRepository().GetHeaderAsync(c, "deck-1", ct)))!.Name);
                break;
            case "FlashcardCardTypes":
                Assert.Equal("Renamed", (await store.ReadAsync((c, ct) => new CardTypeRepository().GetAsync(c, FlashcardCardType.BasicId, ct)))!.Name);
                break;
            case "FlashcardFacts":
                Assert.Equal("two", (await store.ReadAsync((c, ct) => new FactRepository().GetAsync(c, "fact-1", ct)))!.Value("front"));
                break;
            case "FlashcardCards":
                Assert.Equal("Edited", (await store.ReadAsync((c, ct) => new CardRepository().GetAsync(c, "card-1", ct)))!.Front);
                break;
            default:
                Assert.Equal(4, (await store.ReadAsync((c, ct) => new ScheduleRepository().GetAsync(c, "card-1", ct)))!.Reps);
                break;
        }
    }

    private static Task<string?> ReadExtraAsync(FlashcardStore store, string table, string idColumn, string id) =>
        store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT ExtraJson FROM {table} WHERE {idColumn} = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            var value = await cmd.ExecuteScalarAsync(ct);
            return value is null or DBNull ? null : (string)value;
        });

    private static void Delete(string path)
    {
        SqliteTestPools.ClearPoolFor(path);
        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { File.Delete(path + suffix); }
            catch { /* best effort */ }
        }
    }
}
