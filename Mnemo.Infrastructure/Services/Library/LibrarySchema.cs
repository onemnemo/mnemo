namespace Mnemo.Infrastructure.Services.Library;

/// <summary>The tables behind the shared folder tree. Created with IF NOT EXISTS by every store that reads them.</summary>
public static class LibrarySchema
{
    /// <summary>The value the migration writes once folders have moved into <c>LibraryFolders</c>.</summary>
    public const int Version = 1;

    /// <summary>
    /// No foreign keys on purpose: items keep their own FolderId and a missing folder reads as the
    /// root. TrashId is the entry id in the shared ledger while the trash holds the row.
    /// </summary>
    public const string CreateSql = """
        CREATE TABLE IF NOT EXISTS LibraryFolders (
            Id        TEXT PRIMARY KEY,
            ParentId  TEXT NULL,
            Name      TEXT NOT NULL,
            SortOrder INTEGER NOT NULL DEFAULT 0,
            CreatedAt TEXT NOT NULL,
            UpdatedAt TEXT NOT NULL,
            TrashId   TEXT NULL
        );

        CREATE TABLE IF NOT EXISTS LibrarySchemaVersion (
            Version INTEGER PRIMARY KEY
        );

        CREATE INDEX IF NOT EXISTS IX_LibraryFolders_Live ON LibraryFolders(TrashId, SortOrder, Name);
        CREATE INDEX IF NOT EXISTS IX_LibraryFolders_Trash ON LibraryFolders(TrashId) WHERE TrashId IS NOT NULL;
        """;
}
