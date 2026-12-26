using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Models;
using Mnemo.Host.Composition;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Startup;

[Collection(DataRootCollection.Name)]
public sealed class UpgradeCopyStartupTests
{
    // The versions 0.9.6 stored and still opens.
    private const int FlashcardsAt096 = 14;
    private const int MindmapsAt096 = 6;

    [Fact]
    public async Task A_database_from_0_9_6_is_copied_before_its_stores_upgrade_and_only_once()
    {
        using var root = new TemporaryDataRoot();
        var database = Path.Combine(root.Path, "mnemo.db");
        var backups = Path.Combine(root.Path, "backups");
        try
        {
            await using (var conn = new SqliteConnection($"Data Source={database}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText =
                    "CREATE TABLE FlashcardSchemaVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);" +
                    "CREATE TABLE MindmapSchemaVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);";
                await cmd.ExecuteNonQueryAsync();
                for (var v = 1; v <= FlashcardsAt096; v++)
                    await ExecAsync(conn, $"INSERT INTO FlashcardSchemaVersion VALUES ({v}, '2026-12-01');");
                for (var v = 1; v <= MindmapsAt096; v++)
                    await ExecAsync(conn, $"INSERT INTO MindmapSchemaVersion VALUES ({v}, '2026-12-01');");
            }

            // A note written after the copy. A profile from 0.9.6 also has notes when block rows are turned on.
            await StartAsync(async services =>
            {
                var notes = services.GetRequiredService<NoteCommitStore>();
                await notes.PutAsync(new Note { NoteId = "n1", Title = "One" });
                await notes.EnableBlockRowsAsync();
            });

            Assert.Empty(Directory.GetFiles(backups, "mnemo-pre-rows-*"));
            var copy = Assert.Single(Directory.GetFiles(backups, UpgradeCopy.Prefix + "*"));
            Assert.EndsWith(".db", copy, StringComparison.Ordinal);
            Assert.Equal(FlashcardsAt096, await MaxVersionAsync(copy, "FlashcardSchemaVersion"));
            Assert.Equal(MindmapsAt096, await MaxVersionAsync(copy, "MindmapSchemaVersion"));
            Assert.Equal(FlashcardStoreSchema.TargetVersion, await MaxVersionAsync(database, "FlashcardSchemaVersion"));
            Assert.Equal(MindmapStoreSchema.TargetVersion, await MaxVersionAsync(database, "MindmapSchemaVersion"));

            await StartAsync();

            Assert.Single(Directory.GetFiles(backups, UpgradeCopy.Prefix + "*"));
        }
        finally
        {
            using var pooled = new SqliteConnection($"Data Source={database}");
            SqliteConnection.ClearPool(pooled);
        }
    }

    [Fact]
    public async Task A_blocked_backup_folder_stops_startup_before_the_first_store_upgrade()
    {
        using var root = new TemporaryDataRoot();
        var database = Path.Combine(root.Path, "mnemo.db");
        await using (var conn = new SqliteConnection($"Data Source={database};Pooling=False"))
        {
            await conn.OpenAsync();
            await ExecAsync(conn, """
                CREATE TABLE FlashcardSchemaVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);
                INSERT INTO FlashcardSchemaVersion VALUES (14, '2026-12-01');
                CREATE TABLE MindmapSchemaVersion (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);
                INSERT INTO MindmapSchemaVersion VALUES (6, '2026-12-01');
                """);
        }

        await File.WriteAllTextAsync(Path.Combine(root.Path, "backups"), "occupied");

        var failure = await Record.ExceptionAsync(() => StartAsync());

        Assert.Equal(FlashcardsAt096, await MaxVersionAsync(database, "FlashcardSchemaVersion"));
        Assert.Equal(MindmapsAt096, await MaxVersionAsync(database, "MindmapSchemaVersion"));
        Assert.IsAssignableFrom<IOException>(failure);
    }

    [Fact]
    public async Task A_new_profile_gets_no_copy()
    {
        using var root = new TemporaryDataRoot();
        var database = Path.Combine(root.Path, "mnemo.db");
        try
        {
            await StartAsync();

            var backups = Path.Combine(root.Path, "backups");
            Assert.False(Directory.Exists(backups) && Directory.GetFiles(backups, UpgradeCopy.Prefix + "*").Length > 0);
        }
        finally
        {
            using var pooled = new SqliteConnection($"Data Source={database}");
            SqliteConnection.ClearPool(pooled);
        }
    }

    private static async Task StartAsync(Func<IServiceProvider, Task>? then = null)
    {
        var modules = HostComposition.DiscoverModules(out var failures);
        var services = new ServiceCollection();
        HostComposition.AddMnemoBackend(services, modules);
        await using var provider = services.BuildServiceProvider();
        await HostComposition.InitializeBackendAsync(provider, failures);
        if (then is not null)
            await then(provider);
    }

    private static async Task ExecAsync(SqliteConnection conn, string sql)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<long> MaxVersionAsync(string path, string table)
    {
        await using var conn = new SqliteConnection($"Data Source={path};Mode=ReadOnly;Pooling=False");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT MAX(Version) FROM {table};";
        return (long)(await cmd.ExecuteScalarAsync())!;
    }

    [Fact]
    public async Task Every_store_with_a_schema_version_is_copied_before_an_upgrade()
    {
        using var root = new TemporaryDataRoot();
        var database = Path.Combine(root.Path, "mnemo.db");
        try
        {
            await StartAsync();

            await using var conn = new SqliteConnection($"Data Source={database}");
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%SchemaVersion' ORDER BY name";
            var tables = new List<string>();
            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
                tables.Add(reader.GetString(0));

            Assert.Equal(UpgradeCopy.Stores.Select(store => store.VersionTable).Order(StringComparer.Ordinal), tables);
        }
        finally
        {
            using var pooled = new SqliteConnection($"Data Source={database}");
            SqliteConnection.ClearPool(pooled);
        }
    }
}
