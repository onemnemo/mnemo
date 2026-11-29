using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Runs off the writer connection so a listing does not queue behind writes.</summary>
public sealed partial class NoteCommitStore : INoteSummaryStore
{
    /// <summary>Keys arrive as a JSON array because a parameter per note would hit SQLite's variable limit. COALESCE defaults cover keys an older build never wrote.</summary>
    private const string SummarySql =
        """
        SELECT
            Key AS RowKey,
            COALESCE(json_extract(Value, '$.NoteId'), '') AS NoteId,
            COALESCE(json_extract(Value, '$.Sid'), '') AS Sid,
            COALESCE(json_extract(Value, '$.Ver'), 0) AS Ver,
            COALESCE(json_extract(Value, '$.Title'), '') AS Title,
            json_extract(Value, '$.FolderId') AS FolderId,
            json_extract(Value, '$.ParentNoteId') AS ParentNoteId,
            COALESCE(json_extract(Value, '$.Order'), 0) AS NoteOrder,
            COALESCE(json_extract(Value, '$.IsFavorite'), 0) AS IsFavorite,
            json_extract(Value, '$.CreatedAt') AS CreatedAt,
            json_extract(Value, '$.ModifiedAt') AS ModifiedAt,
            json_extract(Value, '$.Emoji') AS Emoji,
            json_extract(Value, '$.Cover') AS Cover,
            json_extract(Value, '$.CoverCrop') AS CoverCrop,
            json_extract(Value, '$.Tags') AS Tags
        FROM Storage
        WHERE Key IN (SELECT value FROM json_each($keys))
        """;

    // The columns of SummarySql are named rather than counted because a miscount would read the next slot.
    private const int RowKeyColumn = 0;
    private const int NoteIdColumn = 1;
    private const int SidColumn = 2;
    private const int VerColumn = 3;
    private const int TitleColumn = 4;
    private const int FolderIdColumn = 5;
    private const int ParentNoteIdColumn = 6;
    private const int OrderColumn = 7;
    private const int IsFavoriteColumn = 8;
    private const int CreatedAtColumn = 9;
    private const int ModifiedAtColumn = 10;
    private const int EmojiColumn = 11;
    private const int CoverColumn = 12;
    private const int CoverCropColumn = 13;
    private const int TagsColumn = 14;

    public async Task<IReadOnlyList<NoteSummary>> ReadSummariesAsync(
        IReadOnlyList<string> noteIds,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(noteIds);
        if (noteIds.Count == 0)
            return [];

        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var keys = new string[noteIds.Count];
        for (var i = 0; i < noteIds.Count; i++)
            keys[i] = NoteKey(noteIds[i]);

        var byKey = new Dictionary<string, NoteSummary>(noteIds.Count, StringComparer.Ordinal);

        await using (var connection = new SqliteConnection(_connectionString))
        {
            await connection.OpenAsync(cancellationToken).ConfigureAwait(false);

            await using (var pragma = connection.CreateCommand())
            {
                // Waits on a lock like the per-note reads did rather than failing.
                pragma.CommandText = "PRAGMA busy_timeout=5000;";
                await pragma.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            }

            await using var cmd = connection.CreateCommand();
            cmd.CommandText = SummarySql;
            cmd.Parameters.AddWithValue("$keys", JsonSerializer.Serialize(keys));

            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                // Keyed by the row's own key because the id it holds can disagree with it.
                if (ReadSummary(reader) is { } summary)
                    byKey[reader.GetString(RowKeyColumn)] = summary;
            }
        }

        // Rebuilt in the order asked for so notes sharing a modification instant keep the caller's order.
        var summaries = new List<NoteSummary>(noteIds.Count);
        foreach (var key in keys)
        {
            if (byKey.TryGetValue(key, out var summary))
                summaries.Add(summary);
        }

        return summaries;
    }

    /// <summary>Null when a timestamp does not read back because a whole load would leave the note out.</summary>
    private static NoteSummary? ReadSummary(SqliteDataReader reader)
    {
        if (!TryReadTimestamp(reader, CreatedAtColumn, out var createdAt) ||
            !TryReadTimestamp(reader, ModifiedAtColumn, out var modifiedAt))
        {
            return null;
        }

        return new NoteSummary(
            reader.GetString(NoteIdColumn),
            reader.GetString(SidColumn),
            reader.GetInt64(VerColumn),
            reader.GetString(TitleColumn),
            ReadOptional(reader, FolderIdColumn),
            ReadOptional(reader, ParentNoteIdColumn),
            reader.GetInt32(OrderColumn),
            reader.GetBoolean(IsFavoriteColumn),
            createdAt,
            modifiedAt,
            ReadOptional(reader, EmojiColumn),
            ReadOptional(reader, CoverColumn),
            ReadOptional(reader, CoverCropColumn),
            ReadTags(reader, TagsColumn));
    }

    private static string? ReadOptional(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    /// <summary>Keeps the kind it was written with. Converting an unlabelled value to UTC would shift it by the machine offset.</summary>
    private static bool TryReadTimestamp(SqliteDataReader reader, int ordinal, out DateTime value)
    {
        if (reader.IsDBNull(ordinal))
        {
            // Absent means now because the model stamps a note built without one.
            value = DateTime.UtcNow;
            return true;
        }

        return DateTime.TryParse(
            reader.GetValue(ordinal) as string,
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind,
            out value);
    }

    /// <summary>Absent reads as an empty list because the model does the same for notes written before tags.</summary>
    private static IReadOnlyList<string> ReadTags(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal)
            ? []
            : JsonSerializer.Deserialize<List<string>>(reader.GetString(ordinal)) ?? [];
}
