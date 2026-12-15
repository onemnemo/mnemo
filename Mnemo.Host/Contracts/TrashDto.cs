using Mnemo.Core.Models.Trash;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/trash/types.ts and must change with it.</summary>
/// <param name="SourceAvailable">False when this build has no module for the kind. The row is shown but cannot be restored here.</param>
public sealed record TrashEntryDto(
    string Id,
    string Kind,
    string ItemId,
    string Title,
    string? Origin,
    int ContainedCount,
    string BatchId,
    DateTime DeletedAt,
    DateTime ExpiresAt,
    bool SourceAvailable)
{
    public static TrashEntryDto FromModel(TrashEntry model) => FromModel(model, sourceAvailable: true);

    public static TrashEntryDto FromModel(TrashEntry model, bool sourceAvailable) => new(
        model.Id,
        model.Kind,
        model.ItemId,
        model.Title,
        model.Origin,
        model.ContainedCount,
        model.BatchId,
        model.DeletedAt.UtcDateTime,
        model.ExpiresAt.UtcDateTime,
        sourceAvailable);
}

/// <summary>Every module delete endpoint answers with this shape so one presenter can raise the Undo toast for all of them.</summary>
public sealed record TrashActionDto(string BatchId, IReadOnlyList<TrashEntryDto> Entries, int SkippedCount, int FailedCount = 0)
{
    public static TrashActionDto FromModel(TrashAction model) => new(
        model.BatchId,
        model.Entries.Select(TrashEntryDto.FromModel).ToList(),
        model.SkippedCount);
}

/// <summary>One page of the trash. Newest first.</summary>
/// <param name="NextCursor">Pass back as <c>cursor</c> for the following page. Null at the end.</param>
public sealed record TrashPageDto(IReadOnlyList<TrashEntryDto> Entries, string? NextCursor)
{
    public static TrashPageDto FromModel(TrashPage model) => new(
        model.Entries.Select(e => TrashEntryDto.FromModel(e.Entry, e.SourceAvailable)).ToList(),
        model.NextCursor);
}

/// <param name="ByKind">Held entries per kind. A kind with nothing held is absent.</param>
public sealed record TrashCountDto(int Count, IReadOnlyDictionary<string, int> ByKind);

/// <param name="EntryIds">Exactly the ids a delete action returned.</param>
/// <param name="DestinationId">Supplied after a first attempt reports that a container is required.</param>
public sealed record TrashRestoreRequestDto(IReadOnlyList<string>? EntryIds, string? DestinationId);

public sealed record TrashRestoreResultDto(
    string EntryId,
    string Kind,
    string ItemId,
    string Title,
    string Outcome,
    string? DestinationId,
    string? DestinationName)
{
    public static TrashRestoreResultDto FromModel(TrashRestoreResult model) => new(
        model.EntryId,
        model.Kind,
        model.ItemId,
        model.Title,
        OutcomeCode(model.Outcome),
        model.DestinationId,
        model.DestinationName);

    private static string OutcomeCode(TrashRestoreOutcome outcome) => outcome switch
    {
        TrashRestoreOutcome.Restored => "restored",
        TrashRestoreOutcome.Missing => "missing",
        TrashRestoreOutcome.Rooted => "rooted",
        TrashRestoreOutcome.DestinationRequired => "destination_required",
        TrashRestoreOutcome.BlockedByContainer => "container_held",
        TrashRestoreOutcome.NoLongerGenerated => "no_longer_generated",
        _ => "missing",
    };
}

/// <param name="RestoredCount">Entries that came back at their original place or at a root.</param>
/// <param name="PendingCount">Entries still held. These wait on a missing destination or a held container or an unknown kind.</param>
public sealed record TrashRestoreResponseDto(
    IReadOnlyList<TrashRestoreResultDto> Results,
    int RestoredCount,
    int PendingCount)
{
    public static TrashRestoreResponseDto FromModel(IReadOnlyList<TrashRestoreResult> results)
    {
        var restored = results.Count(r =>
            r.Outcome is TrashRestoreOutcome.Restored or TrashRestoreOutcome.Rooted);
        var pending = results.Count(r =>
            r.Outcome is TrashRestoreOutcome.DestinationRequired
                or TrashRestoreOutcome.BlockedByContainer
                or TrashRestoreOutcome.NoLongerGenerated);
        return new TrashRestoreResponseDto(
            results.Select(TrashRestoreResultDto.FromModel).ToList(),
            restored,
            pending);
    }
}

public sealed record TrashPurgeResultDto(
    string EntryId,
    string Title,
    bool Purged,
    IReadOnlyList<string> BlockingEntryIds)
{
    public static TrashPurgeResultDto FromModel(TrashPurgeResult model) => new(
        model.EntryId,
        model.Title,
        model.Purged,
        model.BlockingEntryIds);
}

public sealed record TrashEmptyResultDto(int PurgedCount, IReadOnlyList<TrashPurgeResultDto> Blocked)
{
    public static TrashEmptyResultDto FromModel(TrashEmptyResult model) => new(
        model.PurgedCount,
        model.Blocked.Select(TrashPurgeResultDto.FromModel).ToList());
}
