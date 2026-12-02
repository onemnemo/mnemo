using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Databases;

/// <summary>Reads which notes are database rows for the note lists.</summary>
internal static class DatabaseRowIds
{
    private static readonly IReadOnlyDictionary<string, string> None = new Dictionary<string, string>();

    /// <summary>
    /// Note id to database id for every row, or an empty map when there is no store or it cannot be
    /// read. A failing database store must never break a note list, so anything but cancellation is
    /// logged, without note content, and answered as no rows.
    /// </summary>
    public static async Task<IReadOnlyDictionary<string, string>> ReadAsync(
        IDatabaseStore? databases,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        if (databases is null)
            return None;

        try
        {
            return await databases.ListRowDatabaseIdsAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger?.Warning("Databases", $"The database row ids could not be read for a note list: {ex.GetType().Name}.");
            return None;
        }
    }
}
