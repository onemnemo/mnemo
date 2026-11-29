using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Tests;

internal static class SqliteTestPools
{
    public static void ClearPoolFor(string databasePath)
    {
        using var connection = new SqliteConnection($"Data Source={databasePath}");
        SqliteConnection.ClearPool(connection);
    }
}
