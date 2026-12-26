using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Storage;
using Mnemo.Infrastructure.Tests.Flashcards;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Storage;

public sealed class UpgradeCopyTests : IDisposable
{
    private static readonly DateTimeOffset Now = new(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);

    private readonly string _directory = Directory.CreateTempSubdirectory("mnemo_upgradecopy_").FullName;

    public void Dispose() => Directory.Delete(_directory, recursive: true);

    [Fact]
    public async Task A_second_upgrade_with_different_content_keeps_both_copies_even_on_the_same_day()
    {
        var database = Path.Combine(_directory, "mnemo.db");
        await using var conn = new SqliteConnection($"Data Source={database};Pooling=False");
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            CREATE TABLE TestVersion (Version INTEGER PRIMARY KEY);
            INSERT INTO TestVersion VALUES (1);
            CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT);
            INSERT INTO Storage VALUES ('note_n1', '{"Title":"First"}');
            """;
        await cmd.ExecuteNonQueryAsync();

        var first = await CopyAsync(Now);
        cmd.CommandText = """UPDATE Storage SET Value = '{"Title":"Second"}' WHERE Key = 'note_n1';""";
        await cmd.ExecuteNonQueryAsync();
        var second = await CopyAsync(Now.AddHours(1));

        Assert.NotNull(first);
        Assert.NotNull(second);
        Assert.Equal("""{"Title":"First"}""", await ReadNoteAsync(first));
        Assert.Equal("""{"Title":"Second"}""", await ReadNoteAsync(second));

        Task<string?> CopyAsync(DateTimeOffset at) =>
            UpgradeCopy.MakeBeforeUpgradeAsync(database, [("TestVersion", 2)], new TestLogger(), new TestTimeProvider(at));

        static async Task<string?> ReadNoteAsync(string path)
        {
            await using var copy = new SqliteConnection($"Data Source={path};Mode=ReadOnly;Pooling=False");
            await copy.OpenAsync();
            await using var read = copy.CreateCommand();
            read.CommandText = "SELECT Value FROM Storage WHERE Key = 'note_n1';";
            return await read.ExecuteScalarAsync() as string;
        }
    }

    [Fact]
    public async Task A_database_that_is_older_again_after_a_day_gets_a_new_copy()
    {
        var database = Path.Combine(_directory, "mnemo.db");
        await using (var conn = new SqliteConnection($"Data Source={database};Pooling=False"))
        {
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "CREATE TABLE TestVersion (Version INTEGER PRIMARY KEY); INSERT INTO TestVersion VALUES (1);";
            await cmd.ExecuteNonQueryAsync();
        }

        var first = await CopyAsync(Now);
        Assert.NotNull(first);
        Assert.Null(await CopyAsync(Now.AddHours(23)));

        var second = await CopyAsync(Now.AddHours(25));
        Assert.NotNull(second);
        Assert.True(File.Exists(first));
        Assert.NotEqual(first, second);

        Task<string?> CopyAsync(DateTimeOffset at) =>
            UpgradeCopy.MakeBeforeUpgradeAsync(database, [("TestVersion", 2)], new TestLogger(), new TestTimeProvider(at));
    }
}
