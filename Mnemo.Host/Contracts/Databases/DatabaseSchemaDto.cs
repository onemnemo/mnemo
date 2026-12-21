using System.Text.Json;

namespace Mnemo.Host.Contracts.Databases;

/// <summary>
/// One option to create with a property or a type change. <c>Group</c> is <c>todo</c>, <c>doing</c> or
/// <c>done</c> and is required for a status property and refused for the others.
/// </summary>
public sealed record NewDatabaseOptionDto(string? Name, string? Color, string? Group);

/// <summary>
/// A new property. It is always added at the end of the properties. With <c>ViewId</c> it is also listed in that view
/// when the view already lists its visible properties. It goes after <c>AfterPropertyId</c> when that id is in the
/// list and at the end otherwise. <c>AtStart</c> puts it before the first column of that view and writes a visible
/// list when the view has none. <c>AtStart</c> needs <c>ViewId</c> and is refused together with
/// <c>AfterPropertyId</c>. Every other view without a visible list gets one naming what it showed before. The new
/// property then shows only in the view it was added from. <c>Options</c> are allowed for select, multi and status.
/// </summary>
public sealed record AddDatabasePropertyDto(
    string? Name,
    string? Type,
    string? ViewId,
    string? AfterPropertyId,
    IReadOnlyList<NewDatabaseOptionDto>? Options,
    bool? AtStart = null);

/// <summary>
/// A copy of a property with its values. It is named <c>Name</c> and placed right after the original. With
/// <c>ViewId</c> it shows only in that view like a new property.
/// </summary>
public sealed record DuplicateDatabasePropertyDto(string? Name, string? ViewId);

/// <summary>
/// Changes to one property. The <c>Set</c> keys are <c>name</c>, <c>type</c>, <c>deleted</c>, <c>options</c>,
/// <c>description</c>, <c>format</c>, <c>decimals</c>, <c>currency</c>, <c>unit</c>, <c>hour12</c> and
/// <c>default</c>. <c>options</c> holds new options to append. <c>Clear</c> takes the last seven. Only the named keys
/// change. A key in both ends up set.
/// </summary>
public sealed record EditDatabasePropertyDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>A new option, added to the end of the property's options or right after <c>AfterOptionId</c>.</summary>
public sealed record AddDatabaseOptionDto(string? Name, string? Color, string? Group, string? AfterOptionId);

/// <summary>
/// Changes to one option. The <c>Set</c> keys are <c>name</c>, <c>color</c>, <c>group</c> and
/// <c>deleted</c>. The only <c>Clear</c> key is <c>color</c>. A key in both ends up set.
/// </summary>
public sealed record EditDatabaseOptionDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>
/// A new place for an option. It goes right after <c>AfterOptionId</c> or at the start when that is absent.
/// </summary>
public sealed record MoveDatabaseOptionDto(string? AfterOptionId);
