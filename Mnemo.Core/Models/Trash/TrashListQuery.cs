namespace Mnemo.Core.Models.Trash;

public sealed record TrashListQuery(string? Cursor = null, int Limit = 50, string? Kind = null, string? Query = null);
