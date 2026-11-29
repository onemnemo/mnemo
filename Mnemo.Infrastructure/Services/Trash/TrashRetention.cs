using System;

namespace Mnemo.Infrastructure.Services.Trash;

public static class TrashRetention
{
    /// <summary>Long enough to cover a change of mind and a holiday.</summary>
    public const int Days = 30;

    public static DateTimeOffset ExpiresAt(DateTimeOffset deletedAt) => deletedAt.AddDays(Days);
}
