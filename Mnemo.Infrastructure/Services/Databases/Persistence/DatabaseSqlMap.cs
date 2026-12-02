using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>A database as read: the record, and the stored text of the columns a write may leave alone.</summary>
internal sealed record StoredDatabase(DatabaseRecord Record, string PropertiesJson, string ViewsJson, string? ExtraJson);

/// <summary>A row as read: the row, and the stored text of the columns a write may leave alone.</summary>
internal sealed record StoredRow(DatabaseRow Row, string ValuesJson, string? ExtraJson);

/// <summary>
/// Column lists, readers and write SQL for the database tables. Every statement names the columns it
/// knows, so a column a newer build added is neither read nor reset. Nothing here uses
/// <c>INSERT OR REPLACE</c>, which would drop such a column's value.
/// </summary>
internal static class DatabaseSqlMap
{
    public const string DatabaseColumns = "Id, HostNoteId, Placement, Title, PropertiesJson, ViewsJson, CreatedAt, UpdatedAt, ExtraJson";

    public const string RowColumns = "NoteId, DatabaseId, SortKey, ValuesJson, UpdatedAt, ExtraJson, Title, Emoji, CreatedAt, ModifiedAt";

    public const string UpsertDatabaseSql =
        """
        INSERT INTO Databases (Id, HostNoteId, Placement, Title, PropertiesJson, ViewsJson, CreatedAt, UpdatedAt, ExtraJson)
        VALUES ($id, $host, $placement, $title, $properties, $views, $created, $updated, $extra)
        ON CONFLICT(Id) DO UPDATE SET
            HostNoteId = excluded.HostNoteId, Placement = excluded.Placement, Title = excluded.Title,
            PropertiesJson = excluded.PropertiesJson, ViewsJson = excluded.ViewsJson,
            CreatedAt = excluded.CreatedAt, UpdatedAt = excluded.UpdatedAt, ExtraJson = excluded.ExtraJson
        """;

    public const string UpdateDatabaseSql =
        """
        UPDATE Databases SET HostNoteId = $host, Placement = $placement, Title = $title,
            PropertiesJson = $properties, ViewsJson = $views, UpdatedAt = $updated, ExtraJson = $extra
        WHERE Id = $id
        """;

    public const string UpsertRowSql =
        """
        INSERT INTO DatabaseRows (NoteId, DatabaseId, SortKey, ValuesJson, UpdatedAt, ExtraJson, Title, Emoji, CreatedAt, ModifiedAt)
        VALUES ($note, $database, $sort, $values, $updated, $extra, $title, $emoji, $created, $modified)
        ON CONFLICT(NoteId) DO UPDATE SET
            DatabaseId = excluded.DatabaseId, SortKey = excluded.SortKey, ValuesJson = excluded.ValuesJson,
            UpdatedAt = excluded.UpdatedAt, ExtraJson = excluded.ExtraJson, Title = excluded.Title,
            Emoji = excluded.Emoji, CreatedAt = excluded.CreatedAt, ModifiedAt = excluded.ModifiedAt
        """;

    public const string UpdateRowSql =
        """
        UPDATE DatabaseRows SET SortKey = $sort, ValuesJson = $values, UpdatedAt = $updated, ExtraJson = $extra,
            Title = $title, Emoji = $emoji, CreatedAt = $created, ModifiedAt = $modified
        WHERE NoteId = $note
        """;

    // ---- Times -----------------------------------------------------------------------------------

    public static string Ts(DateTimeOffset value) => FlashcardSqlMap.Ts(value);

    private static DateTimeOffset ReadTs(SqliteDataReader reader, int ordinal) => FlashcardSqlMap.ReadTs(reader, ordinal);

    /// <summary>
    /// A note time as the instant it names. A time with no kind is read as UTC, as the note summaries
    /// read it, rather than as the machine's local time.
    /// </summary>
    public static DateTimeOffset NoteTime(DateTime value) => value.Kind switch
    {
        DateTimeKind.Local => new DateTimeOffset(value.ToUniversalTime(), TimeSpan.Zero),
        _ => new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc), TimeSpan.Zero),
    };

    // ---- Readers ---------------------------------------------------------------------------------

    /// <summary>Reads a row of <see cref="DatabaseColumns"/>. Throws <see cref="InvalidDataException"/> when a JSON column is not the shape it should be.</summary>
    public static StoredDatabase ReadDatabase(SqliteDataReader reader)
    {
        var id = reader.GetString(0);
        var propertiesJson = reader.GetString(4);
        var viewsJson = reader.GetString(5);
        var extraJson = reader.IsDBNull(8) ? null : reader.GetString(8);
        try
        {
            var record = new DatabaseRecord(
                id,
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                DatabaseSchemaCodec.DecodeProperties(propertiesJson),
                DatabaseSchemaCodec.DecodeViews(viewsJson),
                ReadTs(reader, 6),
                ReadTs(reader, 7))
            {
                Extra = DatabaseSchemaCodec.DecodeExtra(extraJson),
            };
            return new StoredDatabase(record, propertiesJson, viewsJson, extraJson);
        }
        catch (System.Text.Json.JsonException ex)
        {
            throw new InvalidDataException($"Database {id} has a column that is not valid JSON.", ex);
        }
    }

    /// <summary>Reads a row of <see cref="RowColumns"/>. Throws <see cref="InvalidDataException"/> when a JSON column is not the shape it should be.</summary>
    public static StoredRow ReadRow(SqliteDataReader reader)
    {
        var noteId = reader.GetString(0);
        var valuesJson = reader.GetString(3);
        var extraJson = reader.IsDBNull(5) ? null : reader.GetString(5);
        try
        {
            var row = new DatabaseRow(
                noteId,
                reader.GetString(1),
                reader.GetString(2),
                CellValueCodec.DecodeValues(valuesJson),
                ReadTs(reader, 4))
            {
                Extra = DatabaseSchemaCodec.DecodeExtra(extraJson),
                Title = reader.GetString(6),
                Emoji = reader.IsDBNull(7) ? null : reader.GetString(7),
                CreatedAt = reader.IsDBNull(8) ? null : ReadTs(reader, 8),
                ModifiedAt = reader.IsDBNull(9) ? null : ReadTs(reader, 9),
            };
            return new StoredRow(row, valuesJson, extraJson);
        }
        catch (System.Text.Json.JsonException ex)
        {
            throw new InvalidDataException($"Database row {noteId} has a column that is not valid JSON.", ex);
        }
    }

    // ---- Binders ---------------------------------------------------------------------------------

    public static void BindDatabase(SqliteCommand cmd, DatabaseRecord record, string propertiesJson, string viewsJson, string? extraJson, DateTimeOffset updatedAt)
    {
        Set(cmd, "$id", record.Id);
        Set(cmd, "$host", record.HostNoteId);
        Set(cmd, "$placement", record.Placement);
        Set(cmd, "$title", record.Title);
        Set(cmd, "$properties", propertiesJson);
        Set(cmd, "$views", viewsJson);
        Set(cmd, "$created", Ts(record.CreatedAt));
        Set(cmd, "$updated", Ts(updatedAt));
        Set(cmd, "$extra", extraJson);
    }

    public static void BindRow(SqliteCommand cmd, DatabaseRow row, string valuesJson, string? extraJson, DateTimeOffset updatedAt)
    {
        Set(cmd, "$note", row.NoteId);
        Set(cmd, "$database", row.DatabaseId);
        Set(cmd, "$sort", row.SortKey);
        Set(cmd, "$values", valuesJson);
        Set(cmd, "$updated", Ts(updatedAt));
        Set(cmd, "$extra", extraJson);
        Set(cmd, "$title", row.Title);
        Set(cmd, "$emoji", row.Emoji);
        Set(cmd, "$created", row.CreatedAt is { } created ? Ts(created) : null);
        Set(cmd, "$modified", row.ModifiedAt is { } modified ? Ts(modified) : null);
    }

    /// <summary>Sets a parameter, adding it on first use, so one command can be reused across rows.</summary>
    private static void Set(SqliteCommand cmd, string name, string? value)
    {
        if (!cmd.Parameters.Contains(name))
            cmd.Parameters.Add(name, SqliteType.Text);
        cmd.Parameters[name].Value = value is null ? DBNull.Value : value;
    }
}
