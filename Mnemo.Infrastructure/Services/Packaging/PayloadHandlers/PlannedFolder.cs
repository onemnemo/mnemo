namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

internal sealed record PlannedFolder<T>(T Source, string FinalId, string? ParentId);
