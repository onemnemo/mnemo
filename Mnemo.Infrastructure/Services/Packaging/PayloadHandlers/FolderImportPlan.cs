namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>What <see cref="PackageFolderTree.PlanImport"/> decided.</summary>
/// <param name="Rows">The folders to write, parents first.</param>
/// <param name="IdMap">Each package folder id mapped to the library folder it ends up as, written or joined.</param>
/// <param name="RootedAtTop">The package folders whose parent is not live or closes a loop, so they went to the top. A folder that then joined a same-name top-level folder is listed too.</param>
internal sealed record FolderImportPlan<T>(IReadOnlyList<PlannedFolder<T>> Rows, IReadOnlyDictionary<string, string> IdMap, IReadOnlyList<T> RootedAtTop);
