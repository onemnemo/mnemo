using System;

namespace Mnemo.Core.Models.Trash;

public sealed record TrashEntry
{
    public required string Id { get; init; }

    public required string Kind { get; init; }

    public required string ItemId { get; init; }

    public required string Title { get; init; }

    public string? Origin { get; init; }

    public int ContainedCount { get; init; }

    public required string BatchId { get; init; }

    public required TrashEntryState State { get; init; }

    public required DateTimeOffset DeletedAt { get; init; }

    public required DateTimeOffset ExpiresAt { get; init; }
}
