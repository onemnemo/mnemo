namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>One folder the import writes.</summary>
/// <param name="Source">The package's folder.</param>
/// <param name="FinalId">The id it is written under.</param>
/// <param name="ParentId">The parent it is written under, or null for the top.</param>
internal sealed record PlannedFolder<T>(T Source, string FinalId, string? ParentId);
