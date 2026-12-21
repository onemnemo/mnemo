using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Databases;

/// <summary>
/// Which notes are rows of a database and which are the page of one, for the note lists. Both maps go from
/// note id to database id.
/// </summary>
internal sealed record NoteDatabaseIds(IReadOnlyDictionary<string, string> Rows, IReadOnlyDictionary<string, string> Pages)
{
    private static readonly NoteDatabaseIds None = new(new Dictionary<string, string>(), new Dictionary<string, string>());

    /// <summary>
    /// Every note's ids, or empty maps when there is no store or it cannot be read. A failing database
    /// store must never break a note list, so anything but cancellation is logged, without note content,
    /// and answered as no databases.
    /// </summary>
    public static async Task<NoteDatabaseIds> ReadAsync(
        IDatabaseStore? databases,
        ILoggerService? logger,
        CancellationToken cancellationToken)
    {
        if (databases is null)
            return None;

        try
        {
            return new NoteDatabaseIds(
                await databases.ListRowDatabaseIdsAsync(cancellationToken).ConfigureAwait(false),
                await databases.ListPageDatabaseIdsAsync(cancellationToken).ConfigureAwait(false));
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger?.Warning("Databases", $"The database ids could not be read for a note list: {ex.GetType().Name}.");
            return None;
        }
    }

    /// <summary>The database a note is a row of and the one it is the page of, each null when it is none or the store cannot be read.</summary>
    public static async Task<(string? Row, string? Page)> ReadOneAsync(
        IDatabaseStore? databases,
        ILoggerService? logger,
        string noteId,
        CancellationToken cancellationToken)
    {
        if (databases is null)
            return default;

        try
        {
            return (
                await databases.GetRowDatabaseIdAsync(noteId, cancellationToken).ConfigureAwait(false),
                await databases.GetPageDatabaseIdAsync(noteId, cancellationToken).ConfigureAwait(false));
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger?.Warning("Databases", $"The database of a note could not be read: {ex.GetType().Name}.");
            return default;
        }
    }
}
