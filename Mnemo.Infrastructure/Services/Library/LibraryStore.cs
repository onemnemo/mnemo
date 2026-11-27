using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Library;

/// <summary>The writer and readers for the shared folder tree.</summary>
/// <param name="logger">Where initialization failures are reported.</param>
/// <param name="databasePath">Optional absolute DB path (tests). Defaults to app user data <c>mnemo.db</c>.</param>
public sealed class LibraryStore(ILoggerService logger, string? databasePath = null)
    : SqliteFeatureStore("Library", LibrarySchema.CreateSql, foreignKeys: true, logger, databasePath);
