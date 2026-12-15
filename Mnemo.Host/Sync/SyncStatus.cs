using Microsoft.AspNetCore.Http;
using Mnemo.Sync.Engine;
using Mnemo.Sync.Setup;

namespace Mnemo.Host.Sync;

/// <summary>The strings the sync page branches on. Mirrored by <c>mnemo-web/src/sync/types.ts</c>.</summary>
public static class SyncWire
{
    public const string Ready = "ready";
    public const string Unsupported = "unsupported";
    public const string NotConfigured = "notConfigured";
    public const string OtherInstance = "otherInstance";

    public const string Off = "off";
    public const string SigningIn = "signingIn";
    public const string NeedsLibrary = "needsLibrary";
    public const string Idle = "idle";
    public const string Syncing = "syncing";
    public const string Paused = "paused";
    public const string Retrying = "retrying";

    public const string LibraryMissing = "libraryMissing";
    public const string PassphraseNeeded = "passphraseNeeded";
    public const string CloudDamaged = "cloudDamaged";

    /// <summary>
    /// Set by the host and not the engine. A profile that has a database does not sync because its row notes would
    /// reach other devices.
    /// </summary>
    public const string DatabasesExist = "databasesExist";

    public static string Cloud(SyncCloud cloud) => cloud switch
    {
        SyncCloud.Empty => "empty",
        SyncCloud.HasLibrary => "hasLibrary",
        _ => "unknown",
    };

    public static string Pause(SyncPauseReason reason) => reason switch
    {
        SyncPauseReason.BulkDelete => "bulkDelete",
        SyncPauseReason.DeviceIdentityConflict => "deviceIdentityConflict",
        SyncPauseReason.LibraryChanged => "libraryChanged",
        SyncPauseReason.StorageFull => "storageFull",
        SyncPauseReason.SignedOut => "signedOut",
        SyncPauseReason.ChangesTooLarge => "changesTooLarge",
        _ => throw new ArgumentOutOfRangeException(nameof(reason), reason, "A pause reason has no wire name."),
    };
}

public sealed record SyncAccountDto(bool Connected);

/// <param name="LocalItems">The item count of this device per kind. It is shown with the choice to add them to a
/// different library.</param>
public sealed record SyncPauseDto(string Reason, string? Kind = null, int? Count = null, int? Total = null, IReadOnlyDictionary<string, int>? LocalItems = null);

public sealed record SyncRunCountsDto(
    int Emitted,
    int Fetched,
    int Applied,
    int Merged,
    int Pending,
    int Quarantined,
    int Failed,
    int BlobsUploaded,
    int BlobsDownloaded,
    int BlobsWanted)
{
    public static SyncRunCountsDto? From(SyncRunCounts? counts) => counts is null
        ? null
        : new(counts.Emitted, counts.Fetched, counts.Applied, counts.Merged, counts.Pending, counts.Quarantined,
            counts.Failed, counts.BlobsUploaded, counts.BlobsDownloaded, counts.BlobsWanted);
}

/// <param name="Code">One of "offline", "rateLimited", "transient" and "internal".</param>
public sealed record SyncErrorDto(string Code);

/// <summary>
/// The whole sync state, sent by every route and every <c>sync-status</c> push. <see cref="Revision"/> grows with
/// every change. A client that gets two out of order keeps the higher one.
/// </summary>
public sealed record SyncStatusDto(
    long Revision,
    string Availability,
    string State,
    SyncAccountDto Account,
    string Cloud,
    string? SignInError,
    DateTimeOffset? LastSyncedAt,
    DateTimeOffset? NextRetryAt,
    bool UserPaused,
    string? TurnedOffReason,
    SyncPauseDto? Pause,
    SyncRunCountsDto? LastRun,
    SyncErrorDto? Error,
    int QuarantinedDevices);

/// <summary>
/// The payload of a <c>sync-applied</c> push. It names every kind a run wrote. A kind with too many ids has them left
/// out.
/// </summary>
public sealed record SyncAppliedDto(IReadOnlyList<string> Kinds, IReadOnlyDictionary<string, IReadOnlyList<string>> Ids)
{
    public static SyncAppliedDto? From(SyncRunResult result)
    {
        var kinds = result.AppliedIds.Where(k => k.Value.Count > 0).Select(k => k.Key).Order(StringComparer.Ordinal).ToList();
        if (kinds.Count == 0)
            return null;
        var ids = result.AppliedIds
            .Where(k => k.Value.Count > 0 && k.Value.Count <= SyncHints.MaxIdsPerKind)
            .ToDictionary(k => k.Key, k => (IReadOnlyList<string>)k.Value.Distinct(StringComparer.Ordinal).ToList(), StringComparer.Ordinal);
        return new SyncAppliedDto(kinds, ids);
    }
}

/// <summary>A refused sync request with the HTTP status and the stable code the page picks its text by.</summary>
public sealed class SyncRefusedException : Exception
{
    public SyncRefusedException(int statusCode, string code, string message)
        : base(message)
    {
        StatusCode = statusCode;
        Code = code;
    }

    public int StatusCode { get; }

    public string Code { get; }

    public static SyncRefusedException Conflict(string code, string message) => new(StatusCodes.Status409Conflict, code, message);

    public static SyncRefusedException BadRequest(string code, string message) => new(StatusCodes.Status400BadRequest, code, message);
}
