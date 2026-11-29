using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Inbox;

public sealed class InboxStore(ILoggerService logger, string? databasePath = null)
    : SqliteFeatureStore("Inbox", InboxSchema.CreateSql, foreignKeys: false, logger, databasePath);
