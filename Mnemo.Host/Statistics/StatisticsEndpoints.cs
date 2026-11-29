using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Statistics;

public static class StatisticsEndpoints
{
    public static void MapStatistics(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/stats/record", async (
            string? ns,
            string? kind,
            string? key,
            IStatisticsManager statistics,
            CancellationToken cancellationToken) =>
            (await StatisticsHandler.GetRecordAsync(statistics, ns, kind, key, cancellationToken).ConfigureAwait(false))
                .ToHttpResult());

        endpoints.MapGet("/api/stats/records", async (
            string? ns,
            string? kind,
            string? keyPrefix,
            int? limit,
            bool? desc,
            IStatisticsManager statistics,
            CancellationToken cancellationToken) =>
            (await StatisticsHandler.QueryRecordsAsync(statistics, ns, kind, keyPrefix, limit, desc, cancellationToken).ConfigureAwait(false))
                .ToHttpResult());

        endpoints.MapGet("/api/stats/daily", async (
            string? ns,
            string? kind,
            string? from,
            string? to,
            IStatisticsManager statistics,
            CancellationToken cancellationToken) =>
            (await StatisticsHandler.QueryDailyAsync(statistics, ns, kind, from, to, cancellationToken).ConfigureAwait(false))
                .ToHttpResult());

        // Stat keys are written against the server's day boundary so clients must not guess it.
        endpoints.MapGet("/api/stats/day", async (
            IStudyDayService studyDay,
            CancellationToken cancellationToken) =>
            Results.Ok(new StudyDayDto(
                await studyDay.GetDayStartHourAsync(cancellationToken).ConfigureAwait(false),
                await studyDay.TodayKeyAsync(cancellationToken).ConfigureAwait(false))));
    }

    // The SPA parses every body so an empty 204 would throw. A JSON null keeps no record yet separate from a failed read.
    private static readonly IResult Absent = Results.Content("null", "application/json");

    public static IResult ToHttpResult(this StatRecordResult read) => read.Status switch
    {
        StatRecordStatus.Found => Results.Ok(read.Record),
        StatRecordStatus.Absent => Absent,
        StatRecordStatus.Invalid => Results.BadRequest(
            new ErrorDto("invalid_stat_query", read.ErrorMessage ?? "The request does not describe a record.")),
        _ => Results.Json(
            new ErrorDto("stat_read_failed", read.ErrorMessage ?? "The statistics record could not be read."),
            statusCode: StatusCodes.Status500InternalServerError)
    };

    public static IResult ToHttpResult(this StatListResult read) => read.Status switch
    {
        StatListStatus.Ok => Results.Ok(read.Records),
        StatListStatus.Invalid => Results.BadRequest(
            new ErrorDto("invalid_stat_query", read.ErrorMessage ?? "The request does not describe a query.")),
        _ => Results.Json(
            new ErrorDto("stat_read_failed", read.ErrorMessage ?? "The statistics could not be read."),
            statusCode: StatusCodes.Status500InternalServerError)
    };
}
