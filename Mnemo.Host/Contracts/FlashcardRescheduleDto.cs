namespace Mnemo.Host.Contracts;

/// <summary>
/// MatchInterval also rewrites each card's stability so the spacing matches the scheduler.
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// </summary>
public sealed record SetCardsDueDto(IReadOnlyList<string>? CardIds, int Days, bool MatchInterval);

/// <summary>Reps and lapses are zeroed when KeepCounts is off. The review log is kept either way.</summary>
public sealed record ResetCardsDto(IReadOnlyList<string>? CardIds, bool KeepCounts);

/// <summary>Position is one based and read only for at.</summary>
public sealed record RepositionCardsDto(IReadOnlyList<string>? CardIds, string Place, int? Position);

public sealed record NewQueueDto(int Count);
