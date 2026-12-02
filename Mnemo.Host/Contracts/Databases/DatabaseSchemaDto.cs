using System.Text.Json;

namespace Mnemo.Host.Contracts.Databases;

/// <summary>
/// One option to create with a property or a type change. <c>Group</c> is <c>todo</c>, <c>doing</c> or
/// <c>done</c> and is required for a status property and refused for the others.
/// </summary>
public sealed record NewDatabaseOptionDto(string? Name, string? Color, string? Group);

/// <summary>
/// A new property, always added to the end of the properties. With <c>ViewId</c> and a view that already
/// lists its visible properties, the new property is listed in that view too. It goes after
/// <c>AfterPropertyId</c> when that id is in the list and at the end otherwise. Other views are left
/// alone. <c>Options</c> are allowed for select, multi and status.
/// </summary>
public sealed record AddDatabasePropertyDto(
    string? Name,
    string? Type,
    string? ViewId,
    string? AfterPropertyId,
    IReadOnlyList<NewDatabaseOptionDto>? Options);

/// <summary>
/// Changes to one property. The <c>Set</c> keys are <c>name</c>, <c>type</c>, <c>deleted</c> and
/// <c>options</c>, which holds new options to append. There are no <c>Clear</c> keys. Only the named keys
/// change, and a key in both ends up set.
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

/// <summary>A new place for an option: right after <c>AfterOptionId</c>, or the start when it is absent.</summary>
public sealed record MoveDatabaseOptionDto(string? AfterOptionId);
