namespace Mnemo.Infrastructure.Services.Mindmap.Persistence;

internal static class MindmapStoreSchema
{
    public const int TargetVersion = 8;

    public const string CreateSql = """
        CREATE TABLE IF NOT EXISTS MindmapSchemaVersion (
            Version   INTEGER PRIMARY KEY,
            AppliedAt TEXT NOT NULL
        );

        -- TrashId marks a row the trash holds. It is the entry id in the shared ledger, and while it is
        -- set the row is invisible to every ordinary read: the map is deleted as far as the app is
        -- concerned, and only the recovery screen can bring it back.
        CREATE TABLE IF NOT EXISTS Mindmaps (
            Id              TEXT PRIMARY KEY,
            Title           TEXT NOT NULL,
            SchemaVersion   INTEGER NOT NULL,
            Revision        INTEGER NOT NULL,
            Doc             TEXT NOT NULL,
            CreatedAt       TEXT NOT NULL,
            ModifiedAt      TEXT NOT NULL,
            FolderId        TEXT NULL,
            LinkedDecksJson TEXT NOT NULL DEFAULT '[]',
            TrashId         TEXT NULL,
            Sid             TEXT NULL,
            IsFavorite      INTEGER NOT NULL DEFAULT 0,
            ExtraJson       TEXT NULL
        );

        -- User style templates, global across all maps. The whole template is stored as JSON; Name is
        -- kept as an indexed header column so the picker can list without deserializing every row.
        CREATE TABLE IF NOT EXISTS MindmapStyleTemplates (
            Id        TEXT PRIMARY KEY,
            Name      TEXT NOT NULL,
            Json      TEXT NOT NULL,
            CreatedAt TEXT NOT NULL
        );

        -- Self-contained FTS5 mirror: MapId/ElementId are stored but not tokenized (UNINDEXED); only
        -- Text is searchable. Rows are inserted/deleted per touched element on commit, so DELETE ... WHERE
        -- on the un-indexed columns is used (a standalone FTS5 table supports ordinary DML).
        CREATE VIRTUAL TABLE IF NOT EXISTS MindmapSearch USING fts5(
            MapId UNINDEXED, ElementId UNINDEXED, Text
        );
        """;

    public const string AddFolderIdColumnSql = "ALTER TABLE Mindmaps ADD COLUMN FolderId TEXT NULL;";

    public const string AddLinkedDecksColumnSql = "ALTER TABLE Mindmaps ADD COLUMN LinkedDecksJson TEXT NOT NULL DEFAULT '[]';";

    public const string AddMapTrashIdColumnSql = "ALTER TABLE Mindmaps ADD COLUMN TrashId TEXT NULL;";

    /// <summary>Must run after the migration adds TrashId.</summary>
    public const string TrashIndexSql = """
        CREATE INDEX IF NOT EXISTS IX_Mindmaps_Live ON Mindmaps(TrashId, ModifiedAt DESC);
        CREATE INDEX IF NOT EXISTS IX_Mindmaps_Trash ON Mindmaps(TrashId) WHERE TrashId IS NOT NULL;
        """;

    public const string AddMapSidColumnSql = "ALTER TABLE Mindmaps ADD COLUMN Sid TEXT NULL;";

    public const string AddFavoriteColumnSql = "ALTER TABLE Mindmaps ADD COLUMN IsFavorite INTEGER NOT NULL DEFAULT 0;";

    /// <summary>v7 to v8. Holds fields a newer build wrote on a map row that this one does not read.</summary>
    public const string AddMapExtraJsonColumnSql = "ALTER TABLE Mindmaps ADD COLUMN ExtraJson TEXT NULL;";

    public const string MapSidIndexSql =
        "CREATE UNIQUE INDEX IF NOT EXISTS IX_Mindmaps_Sid ON Mindmaps(Sid) WHERE Sid IS NOT NULL;";
}
