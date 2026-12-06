using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Services;

public sealed class StoreNewerSchemaTests
{
    [Fact]
    public async Task The_flashcard_store_refuses_a_database_from_a_newer_build()
    {
        await AssertRefusedAsync("FlashcardSchemaVersion", path => new FlashcardStore(new TestLogger(), path).InitializeAsync());
    }

    [Fact]
    public async Task The_mindmap_store_refuses_a_database_from_a_newer_build()
    {
        await AssertRefusedAsync("MindmapSchemaVersion", path => new MindmapStore(new TestLogger(), path).InitializeAsync());
    }

    private static async Task AssertRefusedAsync(string versionTable, Func<string, Task> open)
    {
        var path = Path.Combine(Path.GetTempPath(), $"mnemo-newer-schema-{Guid.NewGuid():N}.db");
        try
        {
            await ExecuteAsync(path,
                $"CREATE TABLE {versionTable} (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);" +
                $"INSERT INTO {versionTable} VALUES (999, '2030-01-01');");

            var error = await Assert.ThrowsAsync<NewerSchemaException>(() => open(path));

            Assert.Contains("newer version of Mnemo", error.Message);
            Assert.Equal([versionTable], await TablesAsync(path));
        }
        finally
        {
            SqliteTestPools.ClearPoolFor(path);
            File.Delete(path);
        }
    }

    private static async Task ExecuteAsync(string path, string sql)
    {
        await using var conn = new SqliteConnection($"Data Source={path}");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<List<string>> TablesAsync(string path)
    {
        await using var conn = new SqliteConnection($"Data Source={path}");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;";
        await using var reader = await cmd.ExecuteReaderAsync();
        var names = new List<string>();
        while (await reader.ReadAsync())
            names.Add(reader.GetString(0));
        return names;
    }
}
