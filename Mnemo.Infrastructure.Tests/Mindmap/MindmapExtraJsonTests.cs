using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Mindmap;

public sealed class MindmapExtraJsonTests
{
    private const string Extra = """{"futureField":{"n":1}}""";

    [Fact]
    public async Task An_unknown_field_on_a_map_row_survives_saving_and_filing_the_map()
    {
        await using var h = new MindmapTestHarness();
        var document = Doc("m1", "Rock cycle", 1);
        await h.Store.SaveAsync(document, new MindmapSearchDelta { FullReplace = true });
        await h.DamageAsync($"UPDATE Mindmaps SET ExtraJson = '{Extra}' WHERE Id = $id;", "m1");

        await h.Store.SaveAsync(document with { Title = "Renamed", Revision = 2 }, new MindmapSearchDelta());
        await h.Store.SetFolderAsync("m1", "folder-1");

        Assert.Equal("Renamed", (await h.Store.LoadAsync("m1"))!.Title);
        Assert.Equal(Extra, await ReadExtraAsync(h.DatabasePath, "Mindmaps", "m1"));
    }

    [Fact]
    public async Task A_library_from_before_the_column_gains_it_and_keeps_its_maps()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_mm_extra_{Guid.NewGuid():N}.db");
        try
        {
            await using (var store = new MindmapStore(new TestLogger(), path))
            {
                await store.InitializeAsync();
                await store.SaveAsync(Doc("m1", "Rock cycle", 1), new MindmapSearchDelta { FullReplace = true });
            }

            SqliteTestPools.ClearPoolFor(path);
            await using (var conn = new SqliteConnection($"Data Source={path}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = """
                    ALTER TABLE Mindmaps DROP COLUMN ExtraJson;
                    UPDATE MindmapSchemaVersion SET Version = 6;
                    """;
                await cmd.ExecuteNonQueryAsync();
            }

            await using var reopened = new MindmapStore(new TestLogger(), path);
            await reopened.InitializeAsync();

            Assert.Equal("Rock cycle", (await reopened.LoadAsync("m1"))!.Title);
            Assert.Null(await ReadExtraAsync(path, "Mindmaps", "m1"));
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { File.Delete(path + suffix); }
                catch { /* best effort */ }
            }
        }
    }

    [Fact]
    public async Task Two_instances_opening_an_old_library_at_once_both_succeed()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo_mm_race_{Guid.NewGuid():N}.db");
        try
        {
            await using (var store = new MindmapStore(new TestLogger(), path))
                await store.InitializeAsync();

            SqliteTestPools.ClearPoolFor(path);
            await using (var conn = new SqliteConnection($"Data Source={path}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = """
                    ALTER TABLE Mindmaps DROP COLUMN ExtraJson;
                    UPDATE MindmapSchemaVersion SET Version = 6;
                    """;
                await cmd.ExecuteNonQueryAsync();
            }

            await using var first = new MindmapStore(new TestLogger(), path);
            await using var second = new MindmapStore(new TestLogger(), path);
            await Task.WhenAll(first.InitializeAsync(), second.InitializeAsync());

            Assert.Null(await ReadExtraAsync(path, "Mindmaps", "none"));
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            foreach (var suffix in new[] { "", "-wal", "-shm" })
            {
                try { File.Delete(path + suffix); }
                catch { /* best effort */ }
            }
        }
    }

    [Fact]
    public async Task An_unknown_field_on_a_map_row_survives_the_trash_and_back()
    {
        await using var h = new MindmapTestHarness();
        await h.Store.SaveAsync(Doc("m1", "Rock cycle", 1), new MindmapSearchDelta { FullReplace = true });
        await h.DamageAsync($"UPDATE Mindmaps SET ExtraJson = '{Extra}' WHERE Id = $id;", "m1");

        await h.Store.CaptureMapAsync("m1", "e1");
        var restore = await h.Store.RestoreMapAsync("e1");

        Assert.Equal(Mnemo.Core.Models.Trash.TrashRestoreOutcome.Restored, restore.Outcome);
        Assert.Equal(Extra, await ReadExtraAsync(h.DatabasePath, "Mindmaps", "m1"));
    }

    private static async Task<string?> ReadExtraAsync(string path, string table, string id)
    {
        SqliteTestPools.ClearPoolFor(path);
        await using var conn = new SqliteConnection($"Data Source={path}");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT ExtraJson FROM {table} WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", id);
        var value = await cmd.ExecuteScalarAsync();
        return value is null or DBNull ? null : (string)value;
    }

    private static MindmapDocument Doc(string id, string title, long revision) =>
        new()
        {
            Id = id,
            Title = title,
            Revision = revision,
            CreatedAt = DateTime.UtcNow,
            ModifiedAt = DateTime.UtcNow,
            Elements = [],
        };
}
