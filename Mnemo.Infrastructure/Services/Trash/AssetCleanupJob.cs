using System;

namespace Mnemo.Infrastructure.Services.Trash;

public sealed record AssetCleanupJob(
    string Id,
    string Owner,
    string Path,
    DateTimeOffset EnqueuedAt,
    int Attempts,
    string? LastError);
