using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Packaging;
using ZstdSharp;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters.Anki;

internal enum AnkiPackageVersion
{
    Legacy1 = 1,

    Legacy2 = 2,

    Latest = 3,
}

internal sealed record AnkiPackageContents(
    AnkiPackageVersion Version,
    string CollectionPath,
    IReadOnlyDictionary<string, string> MediaNamesByStoredName,
    IReadOnlyList<TransferWarning> Warnings);

/// <summary>Limits are enforced while copying because zip and zstd headers can declare a size the data does not match.</summary>
internal static class AnkiPackageReader
{
    private const string MetaEntryName = "meta";
    private const string MediaTableEntryName = "media";
    private const string ModernCollectionEntryName = "collection.anki21b";
    private const string LegacyCollectionEntryName = "collection.anki21";
    private const string OldestCollectionEntryName = "collection.anki2";

    /// <summary>The real header is only a few bytes.</summary>
    private const int MaxMetaBytes = 4096;

    private const int PackageMetadataVersionField = 1;
    private const int MediaEntriesEntryField = 1;
    private const int MediaEntryNameField = 1;
    private const int MediaEntryLegacyZipNameField = 255;

    public static Task<AnkiPackageContents> ExtractAsync(
        string packagePath,
        string destinationDirectory,
        CancellationToken cancellationToken) =>
        ExtractAsync(packagePath, destinationDirectory, MnemoPackageService.PackageReadLimits.Default, cancellationToken);

    internal static async Task<AnkiPackageContents> ExtractAsync(
        string packagePath,
        string destinationDirectory,
        MnemoPackageService.PackageReadLimits limits,
        CancellationToken cancellationToken)
    {
        var warnings = new List<TransferWarning>();

        using var archive = ZipFile.OpenRead(packagePath);
        var version = await ReadVersionAsync(archive, warnings, cancellationToken).ConfigureAwait(false);
        var collectionEntryName = SelectCollectionEntryName(archive, version)
            ?? throw new InvalidOperationException("Package does not contain an Anki collection database.");

        var entryCount = 0;
        long totalBytes = 0;
        foreach (var entry in archive.Entries)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.IsNullOrEmpty(entry.Name))
                continue;
            if (string.Equals(entry.FullName, MetaEntryName, StringComparison.Ordinal))
                continue;

            // A modern package ships a stub under an old name. Reading it would import an empty collection.
            if (IsCollectionEntryName(entry.FullName) && !string.Equals(entry.FullName, collectionEntryName, StringComparison.Ordinal))
                continue;

            if (++entryCount > limits.MaxEntryCount)
                throw new InvalidDataException($"Package contains more than {limits.MaxEntryCount} entries.");

            // The copy enforces the real size because a forged header can pass a check that trusts it.
            if (entry.Length > limits.MaxEntryBytes)
                throw new InvalidDataException($"Package entry '{entry.FullName}' exceeds the {limits.MaxEntryBytes / (1024 * 1024)} MB limit.");

            var destinationPath = ResolveDestinationPath(destinationDirectory, entry.FullName, limits);
            var isCollection = string.Equals(entry.FullName, collectionEntryName, StringComparison.Ordinal);
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(destinationPath)!);
                totalBytes += await ExtractEntryAsync(
                    entry, destinationPath, version, limits, limits.MaxTotalBytes - totalBytes, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (!isCollection && ex is IOException or UnauthorizedAccessException or NotSupportedException or ZstdException)
            {
                // An unreadable media file costs one picture. The deck still imports.
                warnings.Add(TransferWarning.Failed("AnkiEntryUnpackFailed", ex, ("entryName", entry.FullName)));
                TryDeleteFile(destinationPath);
            }
        }

        var collectionPath = Path.Combine(destinationDirectory, collectionEntryName);
        if (!File.Exists(collectionPath))
            throw new InvalidOperationException("Package does not contain an Anki collection database.");

        var media = await ReadMediaTableAsync(destinationDirectory, version, warnings, cancellationToken).ConfigureAwait(false);
        return new AnkiPackageContents(version, collectionPath, media, warnings);
    }

    /// <summary>Falls back to the collection file present when the header is absent or names a newer layout.</summary>
    private static async Task<AnkiPackageVersion> ReadVersionAsync(
        ZipArchive archive,
        ICollection<TransferWarning> warnings,
        CancellationToken cancellationToken)
    {
        var meta = archive.GetEntry(MetaEntryName);
        if (meta is not null && meta.Length is > 0 and <= MaxMetaBytes)
        {
            var buffer = new byte[meta.Length];
            int read;
            await using (var stream = meta.Open())
                read = await stream.ReadAtLeastAsync(buffer, buffer.Length, throwOnEndOfStream: false, cancellationToken).ConfigureAwait(false);

            if (TryReadDeclaredVersion(buffer.AsSpan(0, read), out var declared))
            {
                if (declared is >= 1 and <= 3)
                    return (AnkiPackageVersion)declared;

                warnings.Add(TransferWarning.Of("AnkiNewerFormatVersion", ("declaredVersion", declared.ToString(CultureInfo.InvariantCulture))));
                return AnkiPackageVersion.Latest;
            }
        }

        if (archive.GetEntry(ModernCollectionEntryName) is not null)
            return AnkiPackageVersion.Latest;

        return archive.GetEntry(LegacyCollectionEntryName) is not null
            ? AnkiPackageVersion.Legacy2
            : AnkiPackageVersion.Legacy1;
    }

    private static bool TryReadDeclaredVersion(ReadOnlySpan<byte> meta, out int version)
    {
        version = 0;
        var reader = new AnkiProtobufReader(meta);
        while (reader.TryReadFieldHeader(out var field, out var wireType))
        {
            if (field == PackageMetadataVersionField && wireType == AnkiProtobufReader.WireTypeVarint)
            {
                if (!reader.TryReadVarint(out var value))
                    return false;

                version = value > int.MaxValue ? 0 : (int)value;
                return version > 0;
            }

            if (!reader.TrySkip(wireType))
                return false;
        }

        return false;
    }

    private static string? SelectCollectionEntryName(ZipArchive archive, AnkiPackageVersion version)
    {
        if (version == AnkiPackageVersion.Latest)
            return archive.GetEntry(ModernCollectionEntryName) is not null ? ModernCollectionEntryName : null;

        if (archive.GetEntry(LegacyCollectionEntryName) is not null)
            return LegacyCollectionEntryName;

        return archive.GetEntry(OldestCollectionEntryName) is not null ? OldestCollectionEntryName : null;
    }

    private static bool IsCollectionEntryName(string entryName) =>
        string.Equals(entryName, ModernCollectionEntryName, StringComparison.Ordinal) ||
        string.Equals(entryName, LegacyCollectionEntryName, StringComparison.Ordinal) ||
        string.Equals(entryName, OldestCollectionEntryName, StringComparison.Ordinal);

    private static async Task<long> ExtractEntryAsync(
        ZipArchiveEntry entry,
        string destinationPath,
        AnkiPackageVersion version,
        MnemoPackageService.PackageReadLimits limits,
        long remainingTotal,
        CancellationToken cancellationToken)
    {
        await using var source = entry.Open();
        await using var target = File.Create(destinationPath);

        // The format decides because the latest layout compresses each payload.
        if (version != AnkiPackageVersion.Latest)
            return await CopyBoundedAsync(source, target, entry.FullName, limits, remainingTotal, cancellationToken).ConfigureAwait(false);

        await using var decompressed = new DecompressionStream(source);
        return await CopyBoundedAsync(decompressed, target, entry.FullName, limits, remainingTotal, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The count rides the copy because a lying header or a zstd bomb cannot walk past the cap.</summary>
    private static async Task<long> CopyBoundedAsync(
        Stream source,
        Stream destination,
        string entryName,
        MnemoPackageService.PackageReadLimits limits,
        long remainingTotal,
        CancellationToken cancellationToken)
    {
        var buffer = new byte[81920];
        long written = 0;
        int read;
        while ((read = await source.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
        {
            written += read;
            if (written > limits.MaxEntryBytes)
                throw new InvalidDataException($"Package entry '{entryName}' exceeds the {limits.MaxEntryBytes / (1024 * 1024)} MB limit.");
            if (written > remainingTotal)
                throw new InvalidDataException($"Package expands beyond the {limits.MaxTotalBytes / (1024 * 1024)} MB total limit.");

            await destination.WriteAsync(buffer.AsMemory(0, read), cancellationToken).ConfigureAwait(false);
        }

        return written;
    }

    /// <summary>Absolute paths and climbs out of the directory are refused because entry names come from the archive.</summary>
    private static string ResolveDestinationPath(string destinationDirectory, string entryName, MnemoPackageService.PackageReadLimits limits)
    {
        var normalized = entryName.Replace('\\', '/');
        if (normalized.StartsWith('/') || normalized.Contains("../", StringComparison.Ordinal) || normalized.EndsWith("/..", StringComparison.Ordinal))
            throw new InvalidDataException($"Unsafe archive entry path '{entryName}'.");
        if (normalized.Split('/', StringSplitOptions.RemoveEmptyEntries).Length > limits.MaxPathDepth)
            throw new InvalidDataException($"Package entry path '{entryName}' is nested too deeply.");

        string fullPath;
        try
        {
            fullPath = Path.GetFullPath(Path.Combine(destinationDirectory, normalized));
        }
        catch (Exception ex) when (ex is ArgumentException or PathTooLongException or NotSupportedException)
        {
            throw new InvalidDataException($"Unsafe archive entry path '{entryName}'.", ex);
        }

        if (!MnemoAppPaths.IsPathUnder(fullPath, destinationDirectory))
            throw new InvalidDataException($"Unsafe archive entry path '{entryName}'.");

        return fullPath;
    }

    /// <summary>In the latest layout the position in the protobuf list is the name of the file in the archive.</summary>
    private static async Task<IReadOnlyDictionary<string, string>> ReadMediaTableAsync(
        string destinationDirectory,
        AnkiPackageVersion version,
        ICollection<TransferWarning> warnings,
        CancellationToken cancellationToken)
    {
        var empty = new Dictionary<string, string>(StringComparer.Ordinal);
        var tablePath = Path.Combine(destinationDirectory, MediaTableEntryName);
        if (!File.Exists(tablePath))
            return empty;

        try
        {
            if (version != AnkiPackageVersion.Latest)
            {
                var json = await File.ReadAllTextAsync(tablePath, cancellationToken).ConfigureAwait(false);
                return JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? empty;
            }

            var bytes = await File.ReadAllBytesAsync(tablePath, cancellationToken).ConfigureAwait(false);
            return ReadModernMediaTable(bytes);
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException or IOException)
        {
            warnings.Add(TransferWarning.Failed("AnkiMediaTableUnreadable", ex));
            return empty;
        }
    }

    private static Dictionary<string, string> ReadModernMediaTable(ReadOnlySpan<byte> bytes)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        var reader = new AnkiProtobufReader(bytes);
        var position = 0;
        while (reader.TryReadFieldHeader(out var field, out var wireType))
        {
            if (field != MediaEntriesEntryField || wireType != AnkiProtobufReader.WireTypeLengthDelimited)
            {
                if (!reader.TrySkip(wireType))
                    break;
                continue;
            }

            if (!reader.TryReadLengthDelimited(out var entryBytes))
                break;

            // The list is positional. The n-th entry describes the archive member literally named
            // "n", so an unnamed entry still consumes its slot.
            var (name, legacyZipName) = ReadModernMediaEntry(entryBytes);
            var storedName = legacyZipName?.ToString(CultureInfo.InvariantCulture) ?? position.ToString(CultureInfo.InvariantCulture);
            if (!string.IsNullOrEmpty(name))
                map[storedName] = name;
            position++;
        }

        return map;
    }

    private static (string Name, uint? LegacyZipName) ReadModernMediaEntry(ReadOnlySpan<byte> entryBytes)
    {
        var name = string.Empty;
        uint? legacyZipName = null;
        var reader = new AnkiProtobufReader(entryBytes);
        while (reader.TryReadFieldHeader(out var field, out var wireType))
        {
            if (field == MediaEntryNameField && wireType == AnkiProtobufReader.WireTypeLengthDelimited)
            {
                if (!reader.TryReadLengthDelimited(out var raw))
                    break;
                name = Encoding.UTF8.GetString(raw);
                continue;
            }

            if (field == MediaEntryLegacyZipNameField && wireType == AnkiProtobufReader.WireTypeVarint)
            {
                if (!reader.TryReadVarint(out var value))
                    break;
                legacyZipName = value > uint.MaxValue ? null : (uint)value;
                continue;
            }

            if (!reader.TrySkip(wireType))
                break;
        }

        return (name, legacyZipName);
    }

    private static void TryDeleteFile(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
