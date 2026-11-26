using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.ProfileBackup;

namespace Mnemo.Infrastructure.Tests.ProfileBackup;

public sealed class RetiredAssistantKeysBackupTests
{
    [Fact]
    public async Task AnOldBackupStillMatchesItsDeclaredContents()
    {
        using var scratch = new ScratchDatabase();
        await scratch.ExecuteAsync("""
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('User.DisplayName', '"Ada"');
            INSERT INTO Storage VALUES ('AI.EnableAssistant', 'true');
            INSERT INTO Storage VALUES ('AI.Provider.Mode', '"cloud"');
            INSERT INTO Storage VALUES ('Chat.StreamingReveal', '"balanced"');
            INSERT INTO Storage VALUES ('chat_module_history', '{"conversations":[{"id":"c1"}]}');
            """);
        var declaredByOldManifest = new ProfileBackupContentSummary { PortableSettings = 5, Conversations = 1 };

        var actual = await ProfileBackupDatabase.DescribeAsync(scratch.Path, CancellationToken.None);

        Assert.True(ProfileBackupDatabase.ContentSummaryMatches(declaredByOldManifest, actual));
    }

    [Fact]
    public async Task AnOldBackupStillMatchesItsDeclaredContents_WhenItHoldsTheLegacyFlashcardBlob()
    {
        using var scratch = new ScratchDatabase();
        await scratch.ExecuteAsync("""
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('User.DisplayName', '"Ada"');
            INSERT INTO Storage VALUES ('flashcards.state.v2', '{"Decks":[]}');
            """);
        var declaredByOldManifest = new ProfileBackupContentSummary { PortableSettings = 2 };

        var actual = await ProfileBackupDatabase.DescribeAsync(scratch.Path, CancellationToken.None);

        Assert.True(ProfileBackupDatabase.ContentSummaryMatches(declaredByOldManifest, actual));
    }

    [Fact]
    public async Task ANewBackupLeavesTheLegacyFlashcardBlobOut()
    {
        using var scratch = new ScratchDatabase();
        await scratch.ExecuteAsync("""
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('User.DisplayName', '"Ada"');
            INSERT INTO Storage VALUES ('flashcards.state.v2', '{"Decks":[]}');
            """);

        var summary = await ProfileBackupDatabase.SanitizeAndDescribeAsync(scratch.Path, CancellationToken.None);

        Assert.Equal(1, summary.PortableSettings);
        Assert.Equal(["User.DisplayName"], await scratch.KeysAsync());
    }

    [Fact]
    public async Task ANewBackupLeavesTheRetiredValuesOut()
    {
        using var scratch = new ScratchDatabase();
        await scratch.ExecuteAsync("""
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('User.DisplayName', '"Ada"');
            INSERT INTO Storage VALUES ('AI.OpenRouter.ApiKey', '"secret"');
            INSERT INTO Storage VALUES ('AI.AgentMode', 'true');
            INSERT INTO Storage VALUES ('chat_module_history', '{"conversations":[{"id":"c1"}]}');
            """);

        var summary = await ProfileBackupDatabase.SanitizeAndDescribeAsync(scratch.Path, CancellationToken.None);

        Assert.Equal(1, summary.PortableSettings);
        Assert.Equal(0, summary.Conversations);
        Assert.Equal(["User.DisplayName"], await scratch.KeysAsync());
    }

    [Fact]
    public async Task ANewBackupLeavesTheInboxBehind()
    {
        using var scratch = new ScratchDatabase();
        await scratch.ExecuteAsync("""
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('User.DisplayName', '"Ada"');
            CREATE TABLE InboxItems (Id TEXT PRIMARY KEY, Kind TEXT NOT NULL, Title TEXT NOT NULL, Detail TEXT NULL, Action TEXT NULL, ActionArg TEXT NULL, CreatedAt TEXT NOT NULL, ReadAt TEXT NULL, ArchivedAt TEXT NULL);
            INSERT INTO InboxItems (Id, Kind, Title, CreatedAt) VALUES ('a', 'update-ready', 'Update ready', '2026-01-01T00:00:00.0000000Z');
            """);

        await ProfileBackupDatabase.SanitizeAndDescribeAsync(scratch.Path, CancellationToken.None);

        Assert.Equal(0L, await scratch.ScalarAsync("SELECT COUNT(*) FROM InboxItems"));
        Assert.Equal(["User.DisplayName"], await scratch.KeysAsync());
    }

    private sealed class ScratchDatabase : IDisposable
    {
        private readonly string _directory = Directory.CreateTempSubdirectory("mnemo-retired-keys-").FullName;

        public string Path => System.IO.Path.Combine(_directory, "profile.db");

        public async Task ExecuteAsync(string sql)
        {
            await using var connection = new SqliteConnection($"Data Source={Path};Pooling=False");
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = sql;
            await command.ExecuteNonQueryAsync();
        }

        public async Task<object?> ScalarAsync(string sql)
        {
            await using var connection = new SqliteConnection($"Data Source={Path};Mode=ReadOnly;Pooling=False");
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = sql;
            return await command.ExecuteScalarAsync();
        }

        public async Task<string[]> KeysAsync()
        {
            await using var connection = new SqliteConnection($"Data Source={Path};Mode=ReadOnly;Pooling=False");
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT Key FROM Storage ORDER BY Key";
            await using var reader = await command.ExecuteReaderAsync();
            var keys = new List<string>();
            while (await reader.ReadAsync())
                keys.Add(reader.GetString(0));
            return [.. keys];
        }

        public void Dispose()
        {
            try { Directory.Delete(_directory, true); } catch (IOException) { }
        }
    }
}
