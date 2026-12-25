using System.Globalization;

namespace Mnemo.Sync;

/// <summary>
/// The names of the objects in the cloud and the associated data they are sealed with. Both are a stored
/// format. A change here makes every library written before it unreadable.
/// </summary>
/// <remarks>
/// A device writes changesets, snapshots and progress objects under its own folder. The name of a snapshot
/// holds the last changeset it covers. A listing alone tells whether it can fill a gap.
/// </remarks>
internal static class SyncNames
{
    public const string Devices = "devices/";
    public const string Blobs = "blobs/";

    private const string ChangesetFolder = "c";
    private const string SnapshotFolder = "s";
    private const string ChangesetExtension = ".chg";
    private const string SnapshotExtension = ".snp";
    private const string ProgressExtension = ".cur";

    public static string DeviceFolder(string deviceId) => $"{Devices}{deviceId}/";

    public static string Changesets(string deviceId) => $"{Devices}{deviceId}/{ChangesetFolder}/";

    public static string Snapshots(string deviceId) => $"{Devices}{deviceId}/{SnapshotFolder}/";

    public static string Changeset(string deviceId, long seq) =>
        Changesets(deviceId) + Number(seq) + ChangesetExtension;

    public static string Snapshot(string deviceId, long number, long ownSeq) =>
        Snapshots(deviceId) + Number(number) + "-" + Number(ownSeq) + SnapshotExtension;

    public static string Progress(string deviceId, long number) =>
        Snapshots(deviceId) + Number(number) + ProgressExtension;

    public static string Blob(string blobId) => Blobs + blobId;

    public static string ChangesetData(string libraryId, string deviceId, long seq) => Data(libraryId, "cs", deviceId, seq);

    public static string SnapshotData(string libraryId, string deviceId, long number) => Data(libraryId, "ss", deviceId, number);

    public static string ProgressData(string libraryId, string deviceId, long number) => Data(libraryId, "sp", deviceId, number);

    public static string BlobData(string libraryId, string blobId) => $"{libraryId}|blob|{blobId}";

    /// <summary>The device a name belongs to, or null for a name outside the device folders.</summary>
    public static string? DeviceOf(string name)
    {
        var parts = name.Split('/');
        return parts.Length >= 3 && parts[0] == "devices" ? parts[1] : null;
    }

    public static bool TryParseChangeset(string name, out string device, out long seq) =>
        TryParseNumber(name, ChangesetFolder, ChangesetExtension, out device, out seq);

    public static bool TryParseProgress(string name, out string device, out long number) =>
        TryParseNumber(name, SnapshotFolder, ProgressExtension, out device, out number);

    public static bool TryParseSnapshot(string name, out string device, out long number, out long ownSeq)
    {
        number = 0;
        ownSeq = 0;
        if (!TryParse(name, SnapshotFolder, SnapshotExtension, out device, out var text))
            return false;
        var dash = text.IndexOf('-', StringComparison.Ordinal);
        return dash > 0 && TryParseDigits(text.AsSpan(0, dash), out number) && TryParseDigits(text.AsSpan(dash + 1), out ownSeq);
    }

    private static string Number(long value) => value.ToString("D12", CultureInfo.InvariantCulture);

    private static string Data(string libraryId, string tag, string deviceId, long number) =>
        string.Create(CultureInfo.InvariantCulture, $"{libraryId}|{tag}|{deviceId}|{number}");

    private static bool TryParseNumber(string name, string folder, string extension, out string device, out long number)
    {
        number = 0;
        return TryParse(name, folder, extension, out device, out var text) && TryParseDigits(text, out number);
    }

    private static bool TryParseDigits(ReadOnlySpan<char> text, out long number) =>
        long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out number);

    private static bool TryParse(string name, string folder, string extension, out string device, out string stem)
    {
        device = "";
        stem = "";
        var parts = name.Split('/');
        if (parts.Length != 4 || parts[0] != "devices" || parts[2] != folder || !parts[3].EndsWith(extension, StringComparison.Ordinal))
            return false;
        device = parts[1];
        stem = parts[3][..^extension.Length];
        return true;
    }
}
