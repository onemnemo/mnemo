namespace Mnemo.Infrastructure.Services.Trash;

/// <summary>Both tables use IF NOT EXISTS. Reopening an upgraded database changes nothing.</summary>
internal static class TrashSchema
{
    /// <summary>One row per top-level item deleted. The snapshot columns are for display and never drive restore.</summary>
    public const string LedgerSql = @"
CREATE TABLE IF NOT EXISTS TrashEntries (
    Id             TEXT PRIMARY KEY,
    Kind           TEXT NOT NULL,
    ItemId         TEXT NOT NULL,
    Title          TEXT NOT NULL,
    Origin         TEXT NULL,
    ContainedCount INTEGER NOT NULL DEFAULT 0,
    BatchId        TEXT NOT NULL,
    State          TEXT NOT NULL,
    DeletedAt      TEXT NOT NULL,
    ExpiresAt      TEXT NOT NULL,
    ExtraJson      TEXT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_TrashEntries_Item
    ON TrashEntries(Kind, ItemId);
CREATE INDEX IF NOT EXISTS IX_TrashEntries_List
    ON TrashEntries(State, DeletedAt DESC, Id DESC);
CREATE INDEX IF NOT EXISTS IX_TrashEntries_KindList
    ON TrashEntries(State, Kind, DeletedAt DESC, Id DESC);
CREATE INDEX IF NOT EXISTS IX_TrashEntries_Expiry
    ON TrashEntries(State, ExpiresAt);
CREATE INDEX IF NOT EXISTS IX_TrashEntries_Batch
    ON TrashEntries(BatchId);
";

    /// <summary>Written in the same transaction as the last owning row's delete. A crash leaves an orphan file instead of a dangling row.</summary>
    public const string CleanupSql = @"
CREATE TABLE IF NOT EXISTS AssetCleanupJobs (
    Id         TEXT PRIMARY KEY,
    Owner      TEXT NOT NULL,
    Path       TEXT NOT NULL,
    EnqueuedAt TEXT NOT NULL,
    Attempts   INTEGER NOT NULL DEFAULT 0,
    LastError  TEXT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_AssetCleanupJobs_OwnerPath
    ON AssetCleanupJobs(Owner, Path);
";

    /// <summary>Adds the passthrough column to a ledger created before it existed.</summary>
    public const string AddExtraJsonColumnSql = "ALTER TABLE TrashEntries ADD COLUMN ExtraJson TEXT NULL;";

    public const string CreateSql = LedgerSql + CleanupSql;
}
