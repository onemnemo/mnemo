namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>Folders whose parent is not live or closes a loop go to the top. Those that then join a same-name top-level folder are listed too.</summary>
internal sealed record FolderImportPlan<T>(IReadOnlyList<PlannedFolder<T>> Rows, IReadOnlyDictionary<string, string> IdMap, IReadOnlyList<T> RootedAtTop);
