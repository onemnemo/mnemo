namespace Mnemo.Core.Models.Trash;

/// <summary>Origin is display copy and never a restore key.</summary>
public sealed record TrashSnapshot(string Title, string? Origin, int ContainedCount);
