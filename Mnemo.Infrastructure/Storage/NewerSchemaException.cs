using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Storage;

/// <summary>Thrown when a database stores a schema version above the one this build understands.</summary>
public sealed class NewerSchemaException(int stored, int understood) : InvalidOperationException(
    $"This database was written by a newer version of Mnemo (schema {stored}, and this build "
    + $"understands {understood}). Update Mnemo, or start it against a different data folder.")
{
    internal static async Task ThrowIfNewerAsync(SqliteConnection conn, SqliteTransaction? tx, string versionTable, int understood, CancellationToken ct)
    {
        if (!await SqliteCommands.TableExistsAsync(conn, tx, versionTable, ct).ConfigureAwait(false))
            return;
        var stored = await SqliteCommands.ScalarAsync(conn, tx, $"SELECT MAX(Version) FROM {versionTable};", ct).ConfigureAwait(false);
        if (stored is not null and not DBNull && Convert.ToInt32(stored) > understood)
            throw new NewerSchemaException(Convert.ToInt32(stored), understood);
    }
}
