namespace Mnemo.Core.Models.Trash;

public sealed record TrashRestoreResult(
    string EntryId,
    string Kind,
    string ItemId,
    string Title,
    TrashRestoreOutcome Outcome,
    string? DestinationId = null,
    string? DestinationName = null);
