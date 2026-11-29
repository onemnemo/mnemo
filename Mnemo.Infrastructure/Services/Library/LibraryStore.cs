using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Library;

// The database path is for tests and defaults to the app user data mnemo.db.
public sealed class LibraryStore(ILoggerService logger, string? databasePath = null)
    : SqliteFeatureStore("Library", LibrarySchema.CreateSql, foreignKeys: true, logger, databasePath);
