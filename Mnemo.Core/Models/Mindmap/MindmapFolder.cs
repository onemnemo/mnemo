namespace Mnemo.Core.Models.Mindmap;

/// <summary>Folder membership is library metadata stored on the map's storage row. It is not on MindmapDocument.</summary>
public sealed record MindmapFolder(string Id, string Name, string? ParentId, int Order);
