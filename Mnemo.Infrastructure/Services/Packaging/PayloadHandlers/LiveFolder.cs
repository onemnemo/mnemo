namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>A folder the library already has, as the import plan reads it.</summary>
internal sealed record LiveFolder(string Id, string? ParentId, string Name);
