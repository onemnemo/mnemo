using System.IO.Compression;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Packaging;

public sealed class MnemoPackageService : IMnemoPackageService
{
    private const string ManifestPath = "manifest.json";

    /// <summary>A setting rather than a column so no store gains a schema version for it.</summary>
    public const string CollectionIdSettingKey = "Collection.Id";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true
    };

    private readonly IReadOnlyDictionary<string, IMnemoPayloadHandler> _handlers;
    private readonly ISettingsService _settings;
    private readonly ILoggerService _logger;
    private readonly PackageReadLimits _limits;

    public MnemoPackageService(IEnumerable<IMnemoPayloadHandler> handlers, ISettingsService settings, ILoggerService logger)
        : this(handlers, settings, logger, PackageReadLimits.Default)
    {
    }

    internal MnemoPackageService(
        IEnumerable<IMnemoPayloadHandler> handlers,
        ISettingsService settings,
        ILoggerService logger,
        PackageReadLimits limits)
    {
        _settings = settings;
        _logger = logger;
        _limits = limits;
        _handlers = handlers.ToDictionary(h => h.PayloadType, StringComparer.OrdinalIgnoreCase);
    }

    /// <summary>A settings failure costs the manifest its id and not the export.</summary>
    private async Task<string?> ResolveCollectionIdAsync()
    {
        try
        {
            var existing = await _settings.GetAsync<string>(CollectionIdSettingKey, string.Empty).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(existing))
                return existing;

            var minted = Guid.NewGuid().ToString("N");
            await _settings.SetAsync(CollectionIdSettingKey, minted).ConfigureAwait(false);
            return minted;
        }
        catch (Exception ex)
        {
            _logger.Warning("MnemoPackageService", $"Could not resolve the collection id: {ex.Message}");
            return null;
        }
    }

    /// <summary>Applied to uncompressed bytes during the copy because a header can forge its size.</summary>
    internal sealed record PackageReadLimits(int MaxEntryCount, long MaxEntryBytes, long MaxTotalBytes, int MaxPathDepth)
    {
        public static readonly PackageReadLimits Default = new(
            MaxEntryCount: 50_000,
            MaxEntryBytes: 512L * 1024 * 1024,
            MaxTotalBytes: 2L * 1024 * 1024 * 1024,
            MaxPathDepth: 32);
    }

    public async Task<Result<MnemoPackageManifest>> ExportAsync(
        string outputFilePath,
        MnemoPackageExportOptions options,
        CancellationToken cancellationToken = default)
    {
        string? pending = null;
        try
        {
            if (string.IsNullOrWhiteSpace(outputFilePath))
                return Result<MnemoPackageManifest>.Failure("Output file path is required.");

            var selectedTypes = options.PayloadTypes is { Count: > 0 }
                ? new HashSet<string>(options.PayloadTypes, StringComparer.OrdinalIgnoreCase)
                : null;

            var selectedHandlers = _handlers.Values
                .Where(h => selectedTypes == null || selectedTypes.Contains(h.PayloadType))
                .OrderBy(h => h.PayloadType, StringComparer.OrdinalIgnoreCase)
                .ToArray();

            var destination = Path.GetFullPath(outputFilePath);
            var directory = Path.GetDirectoryName(destination)!;
            Directory.CreateDirectory(directory);

            var manifest = new MnemoPackageManifest
            {
                Version = 1,
                Format = "mnemo-package",
                CreatedAtUtc = DateTimeOffset.UtcNow,
                CreatedByAppVersion = options.AppVersion,
                PackageKind = options.PackageKind,
                Kind = MnemoPackageKinds.Normalize(options.Kind),
                CollectionId = await ResolveCollectionIdAsync().ConfigureAwait(false)
            };

            var candidate = Path.Combine(directory, $".mnemo-{Guid.NewGuid():N}.part");
            await using (var output = new FileStream(candidate, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true))
            {
                pending = candidate;
                await WriteArchiveAsync(output, manifest, selectedHandlers, options, cancellationToken).ConfigureAwait(false);
            }
            cancellationToken.ThrowIfCancellationRequested();
            File.Move(candidate, destination, overwrite: true);
            return Result<MnemoPackageManifest>.Success(manifest);
        }
        catch (Exception ex)
        {
            if (pending is not null)
            {
                try
                {
                    File.Delete(pending);
                }
                catch (Exception cleanup) when (cleanup is IOException or UnauthorizedAccessException)
                {
                    _logger.Warning("MnemoPackageService", $"Could not remove the unfinished package at {pending}: {cleanup.Message}");
                }
            }

            _logger.Error("MnemoPackageService", "Failed to export package.", ex);
            return Result<MnemoPackageManifest>.Failure("Failed to export .mnemo package.", ex);
        }
    }

    private static async Task WriteArchiveAsync(
        Stream output,
        MnemoPackageManifest manifest,
        IEnumerable<IMnemoPayloadHandler> selectedHandlers,
        MnemoPackageExportOptions options,
        CancellationToken cancellationToken)
    {
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var handler in selectedHandlers)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var exportData = await handler.ExportAsync(new MnemoPayloadExportContext
                {
                    Options = options
                }, cancellationToken).ConfigureAwait(false);

                if (exportData.Files.Count == 0)
                    continue;

                var payloadRoot = $"payloads/{NormalizePathSegment(handler.PayloadType)}";
                foreach (var pair in exportData.Files)
                {
                    var relative = pair.Key.Replace('\\', '/').TrimStart('/');
                    var entryPath = $"{payloadRoot}/{relative}";
                    var entry = archive.CreateEntry(entryPath, CompressionLevel.Optimal);
                    await using var entryStream = entry.Open();
                    await entryStream.WriteAsync(pair.Value, cancellationToken).ConfigureAwait(false);
                }

                manifest.Entries.Add(new MnemoPackageEntry
                {
                    PayloadType = handler.PayloadType,
                    ItemCount = exportData.ItemCount,
                    SchemaVersion = exportData.SchemaVersion,
                    Path = payloadRoot
                });
            }

            var manifestEntry = archive.CreateEntry(ManifestPath, CompressionLevel.Optimal);
            await using (var manifestStream = manifestEntry.Open())
            {
                await JsonSerializer.SerializeAsync(manifestStream, manifest, JsonOptions, cancellationToken).ConfigureAwait(false);
            }
        }
    }

    public async Task<Result<MnemoPackageResult>> ImportAsync(
        string packageFilePath,
        MnemoPackageImportOptions options,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var previewResult = await ReadPackageManifestAsync(packageFilePath, cancellationToken).ConfigureAwait(false);
            if (!previewResult.IsSuccess)
                return Result<MnemoPackageResult>.Failure(previewResult.ErrorMessage ?? "Failed to read package manifest.", previewResult.Exception);

            var (manifest, archiveEntries) = previewResult.Value;
            var result = new MnemoPackageResult
            {
                Success = true,
                Manifest = manifest
            };

            var selectedTypes = options.PayloadTypes is { Count: > 0 }
                ? new HashSet<string>(options.PayloadTypes, StringComparer.OrdinalIgnoreCase)
                : null;

            // Kept so a payload can follow ids that an earlier payload renamed.
            var remappedIds = new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.OrdinalIgnoreCase);

            foreach (var entry in InImportOrder(manifest.Entries, _handlers))
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (selectedTypes != null && !selectedTypes.Contains(entry.PayloadType))
                    continue;

                if (!_handlers.TryGetValue(entry.PayloadType, out var handler))
                {
                    result.Warnings.Add(TransferWarning.Of("PackageUnknownPayloadSkipped", ("payloadType", entry.PayloadType)));
                    if (options.StrictUnknownPayloads)
                        return Result<MnemoPackageResult>.Failure($"Unknown payload type '{entry.PayloadType}' was skipped.");
                    continue;
                }

                var importResult = await handler.ImportAsync(new MnemoPayloadImportContext
                {
                    Entry = entry,
                    Options = options,
                    Files = FilesUnder(archiveEntries, entry),
                    Manifest = manifest,
                    RemappedIds = new Dictionary<string, IReadOnlyDictionary<string, string>>(remappedIds, StringComparer.OrdinalIgnoreCase)
                }, cancellationToken).ConfigureAwait(false);

                foreach (var (kind, ids) in importResult.RemappedIds)
                    remappedIds[kind] = ids;

                result.ImportedCountsByPayload[entry.PayloadType] = importResult.ImportedCount;
                result.DuplicatedCountsByPayload[entry.PayloadType] = importResult.DuplicatedCount;
                result.SkippedCountsByPayload[entry.PayloadType] = importResult.SkippedCount;
                result.Warnings.AddRange(importResult.Warnings);
            }

            return Result<MnemoPackageResult>.Success(result);
        }
        catch (Exception ex)
        {
            _logger.Error("MnemoPackageService", "Failed to import package.", ex);
            return Result<MnemoPackageResult>.Failure("Failed to import .mnemo package.", ex);
        }
    }

    public async Task<Result<ImportExportPreview>> PreviewAsync(string packageFilePath, CancellationToken cancellationToken = default)
    {
        try
        {
            var previewResult = await ReadPackageManifestAsync(packageFilePath, cancellationToken).ConfigureAwait(false);
            if (!previewResult.IsSuccess)
                return Result<ImportExportPreview>.Failure(previewResult.ErrorMessage ?? "Failed to read package manifest.", previewResult.Exception);

            var (manifest, _) = previewResult.Value;
            var preview = new ImportExportPreview
            {
                CanImport = true,
                ContentType = "package",
                FormatId = "mnemo.package"
            };

            foreach (var entry in manifest.Entries)
            {
                preview.DiscoveredCounts[entry.PayloadType] = entry.ItemCount;
                if (!_handlers.ContainsKey(entry.PayloadType))
                    preview.Warnings.Add(TransferWarning.Of("PackagePreviewUnknownPayload", ("payloadType", entry.PayloadType)));
            }

            return Result<ImportExportPreview>.Success(preview);
        }
        catch (Exception ex)
        {
            _logger.Error("MnemoPackageService", "Failed to preview package.", ex);
            return Result<ImportExportPreview>.Failure("Failed to preview .mnemo package.", ex);
        }
    }

    public async Task<Result<MnemoPackageEvidence>> InspectAsync(string packageFilePath, CancellationToken cancellationToken = default)
    {
        try
        {
            var read = await ReadPackageManifestAsync(packageFilePath, cancellationToken).ConfigureAwait(false);
            if (!read.IsSuccess)
                return Result<MnemoPackageEvidence>.Failure(read.ErrorMessage ?? "Failed to read package manifest.", read.Exception);

            var (manifest, archiveEntries) = read.Value;
            var localCollectionId = await ResolveCollectionIdAsync().ConfigureAwait(false);
            var evidence = new MnemoPackageEvidence
            {
                Kind = MnemoPackageKinds.Normalize(manifest.Kind),
                CollectionId = manifest.CollectionId,
                FromThisCollection = !string.IsNullOrWhiteSpace(manifest.CollectionId)
                    && string.Equals(manifest.CollectionId, localCollectionId, StringComparison.OrdinalIgnoreCase),
                CreatedAtUtc = manifest.CreatedAtUtc,
                CreatedByAppVersion = manifest.CreatedByAppVersion
            };

            foreach (var entry in manifest.Entries)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (!_handlers.TryGetValue(entry.PayloadType, out var handler) || handler is not IMnemoPayloadInspector inspector)
                    continue;

                var payload = await inspector.InspectAsync(new MnemoPayloadImportContext
                {
                    Entry = entry,
                    Options = new MnemoPackageImportOptions { PreviewOnly = true },
                    Files = FilesUnder(archiveEntries, entry),
                    Manifest = manifest
                }, cancellationToken).ConfigureAwait(false);

                evidence.Payloads.Add(payload);
                if (!payload.CanRead)
                    evidence.CanRead = false;
            }

            return Result<MnemoPackageEvidence>.Success(evidence);
        }
        catch (Exception ex)
        {
            _logger.Error("MnemoPackageService", "Failed to inspect package.", ex);
            return Result<MnemoPackageEvidence>.Failure("Failed to inspect .mnemo package.", ex);
        }
    }

    /// <summary>A dependency loop is broken where it closes so nothing is dropped.</summary>
    internal static List<MnemoPackageEntry> InImportOrder(
        IReadOnlyList<MnemoPackageEntry> entries,
        IReadOnlyDictionary<string, IMnemoPayloadHandler> handlers)
    {
        var byType = entries
            .GroupBy(e => e.PayloadType, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);
        var ordered = new List<MnemoPackageEntry>(entries.Count);
        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void Visit(string payloadType)
        {
            if (!visited.Add(payloadType) || !byType.TryGetValue(payloadType, out var group))
                return;
            if (handlers.TryGetValue(payloadType, out var handler))
            {
                foreach (var dependency in handler.ImportsAfter)
                    Visit(dependency);
            }

            ordered.AddRange(group);
        }

        foreach (var entry in entries)
            Visit(entry.PayloadType);
        return ordered;
    }

    private static Dictionary<string, byte[]> FilesUnder(
        IReadOnlyDictionary<string, byte[]> archiveEntries,
        MnemoPackageEntry entry)
    {
        var prefixLength = (entry.Path.TrimEnd('/') + "/").Length;
        return archiveEntries
            .Where(kvp => IsUnderPath(kvp.Key, entry.Path))
            .ToDictionary(kvp => kvp.Key[prefixLength..], kvp => kvp.Value, StringComparer.OrdinalIgnoreCase);
    }

    private async Task<Result<(MnemoPackageManifest Manifest, Dictionary<string, byte[]> Entries)>> ReadPackageManifestAsync(
        string packageFilePath,
        CancellationToken cancellationToken)
    {
        if (!File.Exists(packageFilePath))
            return Result<(MnemoPackageManifest, Dictionary<string, byte[]>)>.Failure("Package file not found.");

        await using var file = File.OpenRead(packageFilePath);
        using var archive = new ZipArchive(file, ZipArchiveMode.Read, leaveOpen: false);

        var manifestEntry = archive.GetEntry(ManifestPath);
        if (manifestEntry == null)
            return NotAPackage("manifest.json is missing from package.");

        MnemoPackageManifest? manifest;
        await using (var manifestStream = manifestEntry.Open())
        {
            manifest = await JsonSerializer.DeserializeAsync<MnemoPackageManifest>(manifestStream, JsonOptions, cancellationToken).ConfigureAwait(false);
        }

        if (manifest == null)
            return NotAPackage("Invalid manifest.json.");
        if (!string.Equals(manifest.Format, "mnemo-package", StringComparison.OrdinalIgnoreCase))
            return NotAPackage("Unsupported package format.");
        if (manifest.Version != 1)
            return Result<(MnemoPackageManifest, Dictionary<string, byte[]>)>.Failure($"Unsupported package version '{manifest.Version}'.", new NotSupportedException());

        var entries = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        var entryCount = 0;
        long totalBytes = 0;
        foreach (var entry in archive.Entries)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.Equals(entry.FullName, ManifestPath, StringComparison.OrdinalIgnoreCase))
                continue;
            if (string.IsNullOrWhiteSpace(entry.Name))
                continue;

            if (++entryCount > _limits.MaxEntryCount)
                throw new PackageTooLargeException($"Package contains more than {_limits.MaxEntryCount} entries.");

            ValidateArchiveEntryPath(entry.FullName);

            // A forged header can pass this gate so the copy enforces the real limit.
            if (entry.Length > _limits.MaxEntryBytes)
                throw new PackageTooLargeException($"Package entry '{entry.FullName}' exceeds the {_limits.MaxEntryBytes / (1024 * 1024)} MB limit.");

            await using var stream = entry.Open();
            var bytes = await ReadEntryAsync(stream, _limits.MaxTotalBytes - totalBytes, entry.FullName, cancellationToken).ConfigureAwait(false);
            totalBytes += bytes.Length;
            entries[entry.FullName.Replace('\\', '/')] = bytes;
        }

        return Result<(MnemoPackageManifest, Dictionary<string, byte[]>)>.Success((manifest, entries));
    }

    /// <summary>The exception carries the reason that a preview shows for the file.</summary>
    private static Result<(MnemoPackageManifest Manifest, Dictionary<string, byte[]> Entries)> NotAPackage(string message) =>
        Result<(MnemoPackageManifest, Dictionary<string, byte[]>)>.Failure(message, new InvalidDataException(message));

    /// <summary>The check runs during the copy and not from the header.</summary>
    private async Task<byte[]> ReadEntryAsync(Stream source, long remainingTotal, string entryName, CancellationToken cancellationToken)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await source.ReadAsync(chunk, cancellationToken).ConfigureAwait(false)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > _limits.MaxEntryBytes)
                throw new PackageTooLargeException($"Package entry '{entryName}' exceeds the {_limits.MaxEntryBytes / (1024 * 1024)} MB limit.");
            if (buffer.Length > remainingTotal)
                throw new PackageTooLargeException($"Package expands beyond the {_limits.MaxTotalBytes / (1024 * 1024)} MB total limit.");
        }

        return buffer.ToArray();
    }

    private void ValidateArchiveEntryPath(string entryPath)
    {
        var normalized = entryPath.Replace('\\', '/');
        if (normalized.StartsWith("/", StringComparison.Ordinal) ||
            normalized.Contains("../", StringComparison.Ordinal) ||
            normalized.Contains("..\\", StringComparison.Ordinal))
        {
            throw new InvalidDataException($"Unsafe archive entry path '{entryPath}'.");
        }

        var depth = normalized.Split('/', StringSplitOptions.RemoveEmptyEntries).Length;
        if (depth > _limits.MaxPathDepth)
            throw new InvalidDataException($"Package entry path '{entryPath}' is nested too deeply.");
    }

    private static bool IsUnderPath(string fullPath, string rootPath)
    {
        var normalizedRoot = rootPath.Replace('\\', '/').TrimEnd('/') + "/";
        var normalizedFull = fullPath.Replace('\\', '/');
        return normalizedFull.StartsWith(normalizedRoot, StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizePathSegment(string value)
    {
        return value.Trim().Replace('\\', '-').Replace('/', '-');
    }
}
