using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Composition;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Infrastructure.Storage;
using TemporaryDataRoot = Mnemo.Host.Tests.Flashcards.FlashcardAssetUploadHttpTests.TemporaryDataRoot;

namespace Mnemo.Host.Tests.Startup;

[Collection(DataRootCollection.Name)]
public sealed class NewerDataStartupTests
{
    [Theory]
    [InlineData("FlashcardSchemaVersion")]
    [InlineData("MindmapSchemaVersion")]
    [InlineData("DatabaseSchemaVersion")]
    public async Task A_database_from_a_newer_build_stops_startup(string versionTable)
    {
        using var root = new TemporaryDataRoot();
        var database = Path.Combine(root.Path, "mnemo.db");
        try
        {
            await using (var conn = new SqliteConnection($"Data Source={database}"))
            {
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText =
                    $"CREATE TABLE {versionTable} (Version INTEGER PRIMARY KEY, AppliedAt TEXT NOT NULL);" +
                    $"INSERT INTO {versionTable} VALUES (999, '2030-01-01');";
                await cmd.ExecuteNonQueryAsync();
            }

            var modules = HostComposition.DiscoverModules(out var failures);
            var services = new ServiceCollection();
            HostComposition.AddMnemoBackend(services, modules);
            await using var provider = services.BuildServiceProvider();

            await Assert.ThrowsAsync<NewerSchemaException>(() => HostComposition.InitializeBackendAsync(provider, failures));
        }
        finally
        {
            using var pooled = new SqliteConnection($"Data Source={database}");
            SqliteConnection.ClearPool(pooled);
        }
    }
}
