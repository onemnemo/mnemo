using System.Text.Json;

namespace Mnemo.Host.Contracts.Databases;

/// <summary>
/// A new view, always added after the others. <c>Layout</c> is <c>table</c>, <c>board</c> or <c>list</c>. It
/// starts with the row order of the view <c>OrderFromViewId</c>, or the order rows were added in without one.
/// </summary>
public sealed record AddDatabaseViewDto(string? Name, string? Layout, string? OrderFromViewId = null);

/// <summary>
/// Changes to one view. The <c>Set</c> keys are <c>name</c>, <c>layout</c>, <c>openIn</c>, <c>visible</c>,
/// <c>widths</c>, <c>calcs</c>, <c>showIcon</c> and <c>group</c>. The <c>Clear</c> keys are those except
/// <c>name</c>, <c>layout</c> and <c>openIn</c>, plus <c>sorts</c> and <c>filters</c>, which empty that list
/// (raw entries included). <c>widths</c> and <c>calcs</c> (property id to a non-empty calculation id, stored
/// as sent) merge the keys they name into the stored map, and <c>group</c> replaces the whole group.
/// A key in both ends up set. When <c>widths</c> or <c>calcs</c> is in both, the map is replaced by the keys sent.
/// </summary>
public sealed record EditDatabaseViewDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>
/// A new filter, added after the view's others. <c>Value</c> is any JSON value except null, and is left
/// out when the condition needs none.
/// </summary>
public sealed record AddViewFilterDto(string? PropertyId, string? Condition, JsonElement Value);

/// <summary>
/// Changes to one filter. The <c>Set</c> keys are <c>propertyId</c>, <c>condition</c> and <c>value</c>.
/// The only <c>Clear</c> key is <c>value</c>. A key in both ends up set.
/// </summary>
public sealed record EditViewFilterDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>A new sort, added after the view's others. <c>Direction</c> is <c>asc</c> or <c>desc</c>.</summary>
public sealed record AddViewSortDto(string? PropertyId, string? Direction);

/// <summary>Changes to one sort. The <c>Set</c> keys are <c>propertyId</c> and <c>direction</c>. There are no <c>Clear</c> keys.</summary>
public sealed record EditViewSortDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>A new place for a view: right after <c>AfterViewId</c>, or first when it is absent.</summary>
public sealed record MoveDatabaseViewDto(string? AfterViewId);

/// <summary>A new place for a sort: right after <c>AfterSortId</c>, or the start when it is absent.</summary>
public sealed record MoveViewSortDto(string? AfterSortId);
