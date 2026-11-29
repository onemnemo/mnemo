namespace Mnemo.Core.Models.Mindmap;

/// <summary>A null AfterId puts the row first. Order is not a field on the row. A delta that listed only the rows would put each one at the end.</summary>
public sealed record MindmapRestorePlacement(string Id, string? AfterId);
