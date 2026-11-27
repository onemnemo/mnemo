using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Inbox;

/// <summary>The writer and readers for the inbox.</summary>
/// <param name="logger">Where initialization failures are reported.</param>
/// <param name="databasePath">Optional absolute DB path (tests). Defaults to app user data <c>mnemo.db</c>.</param>
public sealed class InboxStore(ILoggerService logger, string? databasePath = null)
    : SqliteFeatureStore("Inbox", InboxSchema.CreateSql, foreignKeys: false, logger, databasePath);
