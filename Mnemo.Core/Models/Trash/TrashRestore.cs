namespace Mnemo.Core.Models.Trash;

public sealed record TrashRestore(
    TrashRestoreOutcome Outcome,
    string? DestinationId = null,
    string? DestinationName = null);
