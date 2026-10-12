using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Resets and due dates crossing a <c>.mnemo</c> package, and what a restore refuses to trust.</summary>
public sealed class FlashcardReviewEventPackageTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);
    private const string Deck = "deck-1";

    [Fact]
    public async Task A_round_trip_keeps_every_event_and_the_settings_row_it_names()
    {
        await using var source = await SeededAsync();
        var sent = await FlashcardReviewEventTests.EventsAsync(source);
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var received = await FlashcardReviewEventTests.EventsAsync(target);
        Assert.Equal(2, received.Count);
        Assert.Equal(sent.Select(e => (e.Uid, e.Kind, e.At, e.Before, e.After, e.ParamsId, e.TzId, e.TzOffsetMinutes)),
            received.Select(e => (e.Uid, e.Kind, e.At, e.Before, e.After, e.ParamsId, e.TzId, e.TzOffsetMinutes)));
        var settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));
        Assert.Contains(settings.Id, (await FlashcardSchedulingSettingsTests.StoredSettingsAsync(target)).Keys);
    }

    [Fact]
    public async Task Importing_the_same_package_twice_does_not_repeat_the_events()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.Equal(2, (await FlashcardReviewEventTests.EventsAsync(target)).Count);
    }

    [Fact]
    public async Task A_package_written_before_events_were_recorded_restores_with_none()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var old = Edit(package, connection =>
        {
            Execute(connection, "DROP TABLE ReviewEvents");
            return 0;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(old));

        Assert.Empty(await FlashcardReviewEventTests.EventsAsync(target));
        Assert.NotNull(await target.Store.ReadAsync((conn, ct) => target.Schedules.GetAsync(conn, "r1", ct)));
    }

    [Fact]
    public async Task An_event_outside_its_bounds_is_dropped_and_loose_fields_are_cleared()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditEvents(package, (index, node) =>
        {
            if (index == 0)
            {
                node["kind"] = 9;
                return;
            }

            node["sessionId"] = new string('s', FlashcardReviewEventRestore.MaxIdLength + 1);
            node["tzId"] = new string('z', 65);
            node["tzOffsetMinutes"] = 1441;
            node["paramsId"] = "not-a-stored-row";
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        var kept = Assert.Single(await FlashcardReviewEventTests.EventsAsync(target));
        Assert.Equal("manual-restored", kept.SessionId);
        Assert.Null(kept.TzId);
        Assert.Null(kept.TzOffsetMinutes);
        Assert.Null(kept.ParamsId);
    }

    [Theory]
    [InlineData("state")]
    [InlineData("reps")]
    [InlineData("step")]
    [InlineData("stability")]
    [InlineData("missing")]
    public async Task An_event_with_a_schedule_image_out_of_range_is_dropped(string field)
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditEvents(package, (_, node) =>
        {
            var after = node["after"]!.AsObject();
            switch (field)
            {
                case "state": after["state"] = 7; break;
                case "reps": after["reps"] = -1; break;
                case "step": after["learningStepIndex"] = 1000; break;
                case "stability": after["stability"] = -3.5; break;
                default: node.Remove("before"); break;
            }
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        Assert.Empty(await FlashcardReviewEventTests.EventsAsync(target));
    }

    [Fact]
    public void A_card_the_restore_renamed_gives_its_events_new_ids()
    {
        var row = new ReviewEventSnapshotDto
        {
            Id = 1,
            Uid = ReviewEventUid.For("old", Now, FlashcardReviewEventKind.Reset),
            CardId = "old",
            DeckId = "d",
            SessionId = "manual-x",
            Kind = (int)FlashcardReviewEventKind.Reset,
            At = Now,
            Before = new ScheduleImageSnapshotDto { State = 2, DueDate = Now },
            After = new ScheduleImageSnapshotDto { State = 0, DueDate = Now },
        };
        var decks = new Dictionary<string, string> { ["d"] = "d2" };
        var usable = new HashSet<string>();

        var same = FlashcardReviewEventRestore.TryConvert(row, decks, new Dictionary<string, string>(), usable);
        var renamed = FlashcardReviewEventRestore.TryConvert(row, decks, new Dictionary<string, string> { ["old"] = "new" }, usable);

        Assert.Equal(row.Uid, same!.Uid);
        Assert.Equal("d2", same.DeckId);
        Assert.Equal("new", renamed!.CardId);
        Assert.Equal(ReviewEventUid.For("new", Now, FlashcardReviewEventKind.Reset), renamed.Uid);
    }

    [Theory]
    [InlineData("deckId")]
    [InlineData("cardId")]
    [InlineData("uid")]
    [InlineData("sessionId")]
    public async Task A_null_text_field_drops_or_repairs_the_row_without_aborting_the_restore(string field)
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditEvents(package, (index, node) =>
        {
            if (index == 0)
                node[field] = null;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        var kept = await FlashcardReviewEventTests.EventsAsync(target);
        Assert.Equal(field is "uid" or "sessionId" ? 2 : 1, kept.Count);
        Assert.NotNull(await target.Store.ReadAsync((conn, ct) => target.Schedules.GetAsync(conn, "r1", ct)));
    }

    [Fact]
    public async Task An_event_with_a_negative_row_id_is_dropped()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditEvents(package, (index, node) =>
        {
            if (index == 0)
                node["id"] = -5;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        Assert.Single(await FlashcardReviewEventTests.EventsAsync(target));
    }

    [Fact]
    public void A_restore_reads_at_most_the_event_cap()
    {
        var rows = Enumerable.Range(0, FlashcardReviewEventRestore.MaxEvents + 1).Select(i => new ReviewEventSnapshotDto { Id = i }).ToList();

        Assert.Equal(FlashcardReviewEventRestore.MaxEvents, FlashcardReviewEventRestore.Bounded(rows).Count());
        Assert.Equal(3, FlashcardReviewEventRestore.Bounded(rows.Take(3).ToList()).Count());
    }

    [Fact]
    public async Task An_event_for_a_deck_the_restore_did_not_bring_is_ignored()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditEvents(package, (_, node) => node["deckId"] = "unknown-deck");

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        Assert.Empty(await FlashcardReviewEventTests.EventsAsync(target));
    }

    private static async Task<FlashcardStoreHarness> SeededAsync()
    {
        var h = new FlashcardStoreHarness(Now);
        await h.SeedDeckAsync(Deck);
        var due = Now.AddDays(20);
        await h.AddCardAsync(
            FlashcardStoreHarness.Card("r1", Deck, "Q", "A"),
            new FlashcardSchedule("r1", due, 30d, 6d, 5, 1, FlashcardFsrsState.Review, 0, Now.AddDays(-10)));
        var reschedule = new FlashcardRescheduleService(h.Store, h.Cards, h.Schedules, h.Decks, h.Presets, h.Reviews, new FsrsScheduler(h.Clock), h.Clock);
        await reschedule.SetDueAsync(["r1"], 2, matchInterval: true);
        h.Time.Advance(TimeSpan.FromMinutes(5));
        await reschedule.ResetAsync(["r1"], keepCounts: true);
        return h;
    }

    private static MnemoPayloadExportData EditEvents(MnemoPayloadExportData package, Action<int, JsonObject> edit) =>
        Edit(package, connection =>
        {
            var index = 0;
            var rows = new List<(long Id, string Json)>();
            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "SELECT EventId, Json FROM ReviewEvents ORDER BY EventId";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                    rows.Add((reader.GetInt64(0), reader.GetString(1)));
            }

            Assert.Equal(2, rows.Count);
            foreach (var (id, json) in rows)
            {
                var node = JsonNode.Parse(json)!.AsObject();
                edit(index++, node);
                Execute(connection, "UPDATE ReviewEvents SET Json = $json WHERE EventId = $id", ("$json", node.ToJsonString()), ("$id", id));
            }

            return 0;
        });

    private static MnemoPayloadExportData Edit(MnemoPayloadExportData package, Func<SqliteConnection, int> change)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-events-edit-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, package.Files["flashcards.db"]);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                change(connection);
            }

            var files = new Dictionary<string, byte[]>(package.Files, StringComparer.OrdinalIgnoreCase)
            {
                ["flashcards.db"] = File.ReadAllBytes(path),
            };
            return new MnemoPayloadExportData { ItemCount = package.ItemCount, SchemaVersion = package.SchemaVersion, Files = files };
        }
        finally
        {
            File.Delete(path);
        }
    }

    private static void Execute(SqliteConnection connection, string sql, params (string Name, object Value)[] args)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in args)
            cmd.Parameters.AddWithValue(name, value);
        cmd.ExecuteNonQuery();
    }
}
