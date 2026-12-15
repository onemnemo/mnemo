using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Review ids and the schedule link crossing a <c>.mnemo</c> package.</summary>
public sealed class FlashcardReviewUidPackageTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_round_trip_keeps_every_review_id_and_the_schedule_link()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        Assert.Equal(await UidsAsync(source), await UidsAsync(target));
        Assert.Equal(
            ReviewUid.For("card-1", Now.AddDays(-1), FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied),
            await LinkAsync(target, "card-1"));
    }

    [Fact]
    public async Task Importing_the_same_backup_again_over_itself_adds_no_second_copy_of_a_review()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await FlashcardPackageFixture.Handler(source).ImportAsync(
            FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.Replace));

        Assert.Equal(2, (await UidsAsync(source)).Count);
    }

    [Fact]
    public async Task A_copy_under_new_card_ids_gets_new_review_ids_and_a_link_to_its_own()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var original = await UidsAsync(source);

        await FlashcardPackageFixture.Handler(source).ImportAsync(
            FlashcardPackageFixture.ImportContext(package, ImportConflictPolicy.KeepBoth));

        var all = await UidsAsync(source);
        Assert.Equal(4, all.Count);
        Assert.Equal(4, all.Distinct(StringComparer.Ordinal).Count());
        Assert.Equal(original, all.Intersect(original, StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList());

        var cards = await source.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT CardId, LastReviewUid FROM FlashcardScheduling WHERE LastReviewUid IS NOT NULL";
            var found = new List<(string CardId, string Uid)>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                found.Add((reader.GetString(0), reader.GetString(1)));
            return found;
        });
        Assert.Equal(2, cards.Count);
        foreach (var (cardId, uid) in cards)
        {
            Assert.Equal(
                ReviewUid.For(cardId, Now.AddDays(-1), FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied),
                uid);
        }
    }

    [Fact]
    public async Task A_package_written_before_review_ids_existed_still_imports_and_derives_them()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var old = EditIds(package, (node, name) => node.Remove(name));

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(old));

        Assert.Equal(await UidsAsync(source), await UidsAsync(target));
        Assert.Equal(
            ReviewUid.For("card-1", Now.AddDays(-1), FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied),
            await LinkAsync(target, "card-1"));
    }

    [Fact]
    public async Task A_review_id_that_is_not_one_is_replaced_by_the_derived_id()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditIds(package, (node, name) =>
        {
            node[name] = "../not an id";
            node["tzOffsetMinutes"] = int.MinValue;
            return true;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        var result = await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        Assert.Empty(result.Warnings);
        Assert.Equal(await UidsAsync(source), await UidsAsync(target));
        Assert.Equal(await LinkAsync(source, "card-1"), await LinkAsync(target, "card-1"));
    }

    private static async Task<FlashcardStoreHarness> SeededAsync()
    {
        var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("card-1", deckId, "Q", "A"), FlashcardSchedule.NewFor("card-1", Now));
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            foreach (var (at, grade) in new[] { (Now.AddDays(-2), FlashcardReviewGrade.Good), (Now.AddDays(-1), FlashcardReviewGrade.Again) })
            {
                await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                    FlashcardReviewLog.Unassigned, "card-1", deckId, "s", grade, at, 1, 4, 10, 5,
                    FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct);
            }

            await h.Schedules.UpsertAsync(conn, tx, FlashcardSchedule.NewFor("card-1", Now.AddDays(3)) with
            {
                FsrsState = FlashcardFsrsState.Review,
                LastReviewedAt = Now.AddDays(-1),
                LastReviewUid = ReviewUid.For("card-1", Now.AddDays(-1), FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied),
            }, ct);
        });
        return h;
    }

    private static Task<List<string>> UidsAsync(FlashcardStoreHarness h) =>
        h.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT Uid FROM FlashcardReviews ORDER BY Uid";
            var uids = new List<string>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                uids.Add(reader.GetString(0));
            return uids;
        });

    private static async Task<string?> LinkAsync(FlashcardStoreHarness h, string cardId) =>
        (await h.Store.ReadAsync((conn, ct) => h.Schedules.GetAsync(conn, cardId, ct)))!.LastReviewUid;

    /// <summary>The same package with every review id and schedule link edited.</summary>
    private static MnemoPayloadExportData EditIds(MnemoPayloadExportData package, Func<JsonObject, string, bool> edit)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-no-uid-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, package.Files["flashcards.db"]);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                var removed = Rewrite(connection, "Reviews", "ReviewId", node => edit(node.AsObject(), "uid") ? 1 : 0);
                removed += Rewrite(connection, "Decks", "DeckId", node =>
                    (node["cards"]?.AsArray() ?? []).Count(card => edit(card!.AsObject(), "lastReviewUid")));
                // If a property is renamed nothing is removed and the test would prove nothing.
                Assert.Equal(3, removed);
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

    private static int Rewrite(SqliteConnection connection, string table, string key, Func<JsonNode, int> edit)
    {
        var changed = 0;
        var rows = new List<(object Key, string Json)>();
        using (var read = connection.CreateCommand())
        {
            read.CommandText = $"SELECT {key}, Json FROM {table}";
            using var reader = read.ExecuteReader();
            while (reader.Read())
                rows.Add((reader.GetValue(0), reader.GetString(1)));
        }

        foreach (var (id, json) in rows)
        {
            var node = JsonNode.Parse(json)!;
            changed += edit(node);
            using var write = connection.CreateCommand();
            write.CommandText = $"UPDATE {table} SET Json = $json WHERE {key} = $key";
            write.Parameters.AddWithValue("$json", node.ToJsonString());
            write.Parameters.AddWithValue("$key", id);
            write.ExecuteNonQuery();
        }

        return changed;
    }
}
