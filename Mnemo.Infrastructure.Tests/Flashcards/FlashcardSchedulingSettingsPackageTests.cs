using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Scheduling settings and zones crossing a <c>.mnemo</c> package.</summary>
public sealed class FlashcardSchedulingSettingsPackageTests
{
    private static readonly DateTimeOffset Now = new(2026, 3, 4, 9, 0, 0, TimeSpan.Zero);
    private static readonly FlashcardSchedulingSettings Settings = FlashcardSchedulingParams.For(FlashcardPreset.CreateStandard(Now));

    [Fact]
    public async Task A_round_trip_keeps_each_reviews_settings_and_zone_and_the_settings_row()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(package));

        var reviews = await ReviewsAsync(target);
        Assert.Equal(2, reviews.Count);
        var withSettings = reviews.Single(r => r.ParamsId is not null);
        Assert.Equal(Settings.Id, withSettings.ParamsId);
        Assert.Equal("Europe/Oslo", withSettings.TzId);
        Assert.Equal(60, withSettings.TzOffsetMinutes);
        Assert.Equal(1, withSettings.StepIndexAfter);
        Assert.Equal(Now.AddMinutes(10), withSettings.DueAfter);
        Assert.Equal(new Dictionary<string, string> { [Settings.Id] = Settings.Json }, await FlashcardSchedulingSettingsTests.StoredSettingsAsync(target));

        // The review recorded before settings existed stays unknown rather than being filled in.
        var unknown = reviews.Single(r => r.ParamsId is null);
        Assert.Null(unknown.TzId);
        Assert.Null(unknown.TzOffsetMinutes);
        Assert.Null(unknown.StepIndexAfter);
        Assert.Null(unknown.DueAfter);
    }

    [Fact]
    public async Task A_package_written_before_settings_were_recorded_still_imports_with_none()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var old = Rewrite(package, drop: true, tamper: false);

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(old));

        var reviews = await ReviewsAsync(target);
        Assert.Equal(2, reviews.Count);
        Assert.All(reviews, r => Assert.Null(r.ParamsId));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(target));
    }

    [Fact]
    public async Task Settings_whose_text_does_not_match_their_id_are_dropped_and_the_review_is_kept()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var forged = Rewrite(package, drop: false, tamper: true);

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(forged));

        var reviews = await ReviewsAsync(target);
        Assert.Equal(2, reviews.Count);
        Assert.All(reviews, r => Assert.Null(r.ParamsId));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(target));
    }

    [Fact]
    public async Task A_zone_id_or_offset_outside_its_bounds_is_stored_as_unknown()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var edited = EditTable(package, "Reviews", "ReviewId", node =>
        {
            if (node["paramsId"] is null)
                return;
            node["tzId"] = new string('z', 65);
            node["tzOffsetMinutes"] = 1441;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        var review = (await ReviewsAsync(target)).Single(r => r.ParamsId is not null);
        Assert.Null(review.TzId);
        Assert.Null(review.TzOffsetMinutes);
    }

    [Fact]
    public async Task Settings_that_hash_correctly_but_are_out_of_range_are_dropped_with_their_link()
    {
        await using var source = await SeededAsync();
        var package = await FlashcardPackageFixture.Handler(source).ExportAsync(FlashcardPackageFixture.ExportContext());
        var forged = Settings.Json.Replace("\"fsrs-6\"", "\"fsrs-9\"", StringComparison.Ordinal);
        var forgedId = FlashcardSchedulingParams.IdOf(forged);
        var edited = EditTable(package, "SchedulingSettings", "SettingsId", node =>
        {
            node["id"] = forgedId;
            node["json"] = forged;
        });
        edited = EditTable(edited, "Reviews", "ReviewId", node =>
        {
            if (node["paramsId"] is not null)
                node["paramsId"] = forgedId;
        });

        await using var target = new FlashcardStoreHarness(Now);
        await target.Store.InitializeAsync();
        await FlashcardPackageFixture.Handler(target).ImportAsync(FlashcardPackageFixture.ImportContext(edited));

        var reviews = await ReviewsAsync(target);
        Assert.Equal(2, reviews.Count);
        Assert.All(reviews, r => Assert.Null(r.ParamsId));
        Assert.Empty(await FlashcardSchedulingSettingsTests.StoredSettingsAsync(target));
    }

    private static async Task<FlashcardStoreHarness> SeededAsync()
    {
        var h = new FlashcardStoreHarness(Now);
        var deckId = await h.SeedDeckAsync();
        await h.AddCardAsync(FlashcardStoreHarness.Card("card-1", deckId, "Q", "A"), FlashcardSchedule.NewFor("card-1", Now));
        await h.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await h.Reviews.EnsureSettingsAsync(conn, tx, Settings, ct);
            await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "card-1", deckId, "s", FlashcardReviewGrade.Good, Now.AddDays(-2), 1, 4, 10, 5,
                FlashcardFsrsState.Review, FlashcardFsrsState.Review), ct);
            await h.Reviews.AppendAsync(conn, tx, new FlashcardReviewLog(
                FlashcardReviewLog.Unassigned, "card-1", deckId, "s", FlashcardReviewGrade.Again, Now.AddDays(-1), 1, 4, 10, 5,
                FlashcardFsrsState.Review, FlashcardFsrsState.Review,
                ParamsId: Settings.Id, TzId: "Europe/Oslo", TzOffsetMinutes: 60,
                StepIndexAfter: 1, DueAfter: Now.AddMinutes(10)), ct);
        });
        return h;
    }

    private static Task<IReadOnlyList<FlashcardReviewLog>> ReviewsAsync(FlashcardStoreHarness h) =>
        h.Store.ReadAsync((conn, ct) => h.Reviews.ListAllForDeckAsync(conn, "deck-1", ct));

    /// <summary>The package as an older build wrote it, or with the settings text altered.</summary>
    private static MnemoPayloadExportData Rewrite(MnemoPayloadExportData package, bool drop, bool tamper)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-settings-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, package.Files["flashcards.db"]);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                if (drop)
                {
                    Execute(connection, "DROP TABLE SchedulingSettings");
                    var stripped = 0;
                    foreach (var (id, json) in Read(connection, "SELECT ReviewId, Json FROM Reviews"))
                    {
                        var node = JsonNode.Parse(json)!.AsObject();
                        foreach (var name in new[] { "paramsId", "tzId", "tzOffsetMinutes", "stepIndexAfter", "dueAfter" })
                            stripped += node.Remove(name) ? 1 : 0;
                        Execute(connection, "UPDATE Reviews SET Json = $json WHERE ReviewId = $id", ("$json", node.ToJsonString()), ("$id", id));
                    }

                    // Guards the fixture: a renamed property would leave the package untouched.
                    Assert.Equal(10, stripped);
                }

                if (tamper)
                {
                    var changed = Execute(connection, "UPDATE SchedulingSettings SET Json = replace(Json, '\\u0022retention\\u0022:900000', '\\u0022retention\\u0022:800000')");
                    Assert.Equal(1, changed);
                }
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

    private static MnemoPayloadExportData EditTable(MnemoPayloadExportData package, string table, string key, Action<JsonObject> edit)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-settings-edit-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(path, package.Files["flashcards.db"]);
            using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                connection.Open();
                foreach (var (id, json) in Read(connection, $"SELECT {key}, Json FROM {table}"))
                {
                    var node = JsonNode.Parse(json)!.AsObject();
                    edit(node);
                    Execute(connection, $"UPDATE {table} SET Json = $json WHERE {key} = $key", ("$json", node.ToJsonString()), ("$key", id));
                }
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

    private static List<(object Id, string Json)> Read(SqliteConnection connection, string sql)
    {
        var rows = new List<(object, string)>();
        using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
            rows.Add((reader.GetValue(0), reader.GetString(1)));
        return rows;
    }

    private static int Execute(SqliteConnection connection, string sql, params (string Name, object Value)[] args)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (name, value) in args)
            cmd.Parameters.AddWithValue(name, value);
        return cmd.ExecuteNonQuery();
    }
}
