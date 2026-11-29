namespace Mnemo.Core.Models.Mindmap;

/// <summary>External callers use the Sid. The document Id stays internal.</summary>
public sealed record MindmapIdentity(string Id, string Sid);
