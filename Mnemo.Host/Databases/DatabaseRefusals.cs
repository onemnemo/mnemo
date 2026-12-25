using Microsoft.AspNetCore.Http;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Databases;

/// <summary>
/// The answers of the database routes to a request they refuse. The web reads the code and never the message.
/// </summary>
internal static class DatabaseRefusals
{
    public static IResult Invalid(string message, string code = "invalid_request") =>
        Results.BadRequest(new ErrorDto(code, message));

    public static IResult UnknownDatabase(string id) =>
        Results.NotFound(new ErrorDto("unknown_database", $"No database '{id}'."));

    public static IResult UnknownRow(string noteId) =>
        Results.NotFound(new ErrorDto("unknown_row", $"No row '{noteId}' in that database."));

    public static IResult UnknownProperty(string id) =>
        Results.NotFound(new ErrorDto("unknown_property", $"No property '{id}' in that database."));

    public static IResult UnknownOption(string id) =>
        Results.NotFound(new ErrorDto("unknown_option", $"No option '{id}' on that property."));

    public static IResult UnknownView(string id) =>
        Results.NotFound(new ErrorDto("unknown_view", $"No view '{id}' in that database."));

    public static IResult UnknownFilter(string id) =>
        Results.NotFound(new ErrorDto("unknown_filter", $"No filter '{id}' on that view."));

    public static IResult UnknownSort(string id) =>
        Results.NotFound(new ErrorDto("unknown_sort", $"No sort '{id}' on that view."));

    public static IResult ReadOnlyElement(string id) =>
        Invalid($"'{id}' was written by a newer version and cannot be changed here.", "database_element_readonly");

    public static IResult ReadOnlyCell(string propertyId) =>
        Invalid($"The cell for property '{propertyId}' cannot be written.", "database_cell_readonly");

    public static IResult PropertyType(string message) => Invalid(message, "database_property_type");

    public static IResult ReservedProperty() =>
        Invalid("The Name property cannot be retyped or deleted.", "database_property_reserved");

    public static IResult ViewLayout() => Invalid("A layout is table, board or list.", "database_view_layout");

    public static IResult LastView() =>
        Results.Conflict(new ErrorDto("database_last_view", "A database keeps at least one view this version can show."));

    /// <summary>The answer to a write the store refused.</summary>
    public static IResult Of(DatabaseFailure failure, string databaseId) => failure.Kind switch
    {
        DatabaseFailureKind.BatchInvalid => Invalid(failure.Message, failure.Code ?? "invalid_request"),
        DatabaseFailureKind.DatabaseMissing => UnknownDatabase(databaseId),
        DatabaseFailureKind.RowMissing => Results.NotFound(new ErrorDto("unknown_row", failure.Message)),
        DatabaseFailureKind.ViewMissing => Results.NotFound(new ErrorDto("unknown_view", failure.Message)),
        DatabaseFailureKind.RowMoved => Results.Conflict(new ErrorDto("database_row_moved", failure.Message)),
        DatabaseFailureKind.IdTaken => Results.Conflict(new ErrorDto("database_exists", failure.Message)),
        DatabaseFailureKind.ParentUnavailable => Invalid(failure.Message, "unknown_note"),
        DatabaseFailureKind.HostUnavailable => Results.Conflict(new ErrorDto("database_host_unavailable", "The page that holds this database is missing or in the trash.")),
        DatabaseFailureKind.NeighbourNotInDatabase => Invalid(failure.Message, "database_neighbour_missing"),
        DatabaseFailureKind.NeighboursOutOfOrder => Invalid(failure.Message, "database_position_invalid"),
        _ => Results.Json(new ErrorDto("database_failed", "The database could not be changed."), statusCode: StatusCodes.Status500InternalServerError),
    };
}
