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
