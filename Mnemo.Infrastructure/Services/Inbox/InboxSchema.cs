namespace Mnemo.Infrastructure.Services.Inbox;

public static class InboxSchema
{
    public const int ArchiveRetentionDays = 90;

    public const string CreateSql = """
        CREATE TABLE IF NOT EXISTS InboxItems (
            Id         TEXT PRIMARY KEY,
            Kind       TEXT NOT NULL,
            Title      TEXT NOT NULL,
            Detail     TEXT NULL,
            Action     TEXT NULL,
            ActionArg  TEXT NULL,
            CreatedAt  TEXT NOT NULL,
            ReadAt     TEXT NULL,
            ArchivedAt TEXT NULL
        );

        CREATE INDEX IF NOT EXISTS IX_InboxItems_Live ON InboxItems(ArchivedAt, CreatedAt DESC);
        """;
}
