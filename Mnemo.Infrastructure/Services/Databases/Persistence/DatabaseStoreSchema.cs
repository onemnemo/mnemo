namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>DDL for the database tables, which live in <c>mnemo.db</c> beside the notes.</summary>
internal static class DatabaseStoreSchema
{
    /// <summary>
    /// The schema version this version of the app writes. A file on a higher one is refused. Version 2 added a table
    /// and <see cref="CreateSql"/> creates it in any file.
    /// </summary>
    public const int TargetVersion = 2;

    /// <summary>
    /// Columns added after version 1, for files that already have the tables. Every column added
    /// later is null or has a default, so rows already in the file stay valid. Version 2 added a table,
    /// which <see cref="CreateSql"/> makes in any file.
    /// </summary>
    public static readonly (string Table, string Column, string Definition)[] AddedColumns = [];

    public const string CreateSql = """
        CREATE TABLE IF NOT EXISTS DatabaseSchemaVersion (
            Version   INTEGER PRIMARY KEY,
            AppliedAt TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS Databases (
            Id             TEXT PRIMARY KEY,
            HostNoteId     TEXT NOT NULL,
            Placement      TEXT NOT NULL,
            Title          TEXT NOT NULL DEFAULT '',
            PropertiesJson TEXT NOT NULL DEFAULT '[]',
            ViewsJson      TEXT NOT NULL DEFAULT '[]',
            CreatedAt      TEXT NOT NULL,
            UpdatedAt      TEXT NOT NULL,
            ExtraJson      TEXT NULL,
            -- Local only, never synced: 1 when the host note's stored body holds a Database block with this id.
            InHostBody     INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS IX_Databases_Host ON Databases(HostNoteId);

        CREATE TABLE IF NOT EXISTS DatabaseRows (
            NoteId     TEXT PRIMARY KEY,
            DatabaseId TEXT NOT NULL,
            SortKey    TEXT NOT NULL,
            ValuesJson TEXT NOT NULL DEFAULT '{}',
            UpdatedAt  TEXT NOT NULL,
            ExtraJson  TEXT NULL,
            Title      TEXT NOT NULL DEFAULT '',
            Emoji      TEXT NULL,
            CreatedAt  TEXT NULL,
            ModifiedAt TEXT NULL
        );
        CREATE INDEX IF NOT EXISTS IX_DatabaseRows_Db_Sort ON DatabaseRows(DatabaseId, SortKey, NoteId);

        -- Only rows someone placed in a view. A row without an entry sits by its DatabaseRows.SortKey.
        CREATE TABLE IF NOT EXISTS DatabaseRowOrders (
            DatabaseId TEXT NOT NULL,
            NoteId     TEXT NOT NULL,
            ViewId     TEXT NOT NULL,
            SortKey    TEXT NOT NULL,
            PRIMARY KEY (DatabaseId, NoteId, ViewId)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS IX_DatabaseRowOrders_Db_Sort ON DatabaseRowOrders(DatabaseId, SortKey);
        """;
}
