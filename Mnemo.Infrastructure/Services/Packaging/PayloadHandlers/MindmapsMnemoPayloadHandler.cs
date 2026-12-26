using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <remarks>A local template with the same id is left untouched. An import never overwrites the user's templates.</remarks>
public sealed class MindmapsMnemoPayloadHandler : IMnemoPayloadHandler, IMnemoPayloadInspector
{
    private const string DatabaseFileName = "mindmaps.db";
    private const string AssetPrefix = "assets/images/";

    private const int PayloadSchemaVersion = 2;

    private readonly IMindmapService _mindmaps;
    private readonly IMindmapStore _store;
    private readonly IMindmapTrashStore _trash;
    private readonly ILoggerService _logger;
    private readonly SharedImageStore _images;

    public MindmapsMnemoPayloadHandler(IMindmapService mindmaps, IMindmapStore store, IMindmapTrashStore trash, ILoggerService logger, SharedImageStore images)
    {
        _mindmaps = mindmaps;
        _store = store;
        _trash = trash;
        _logger = logger;
        _images = images;
    }

    public string PayloadType => "mindmaps";

    public IReadOnlyCollection<string> ImportsAfter { get; } = ["notes", "flashcards"];

    public async Task<MnemoPayloadExportData> ExportAsync(MnemoPayloadExportContext context, CancellationToken cancellationToken = default)
    {
        var selected = ResolveSelectedMapIds(context.Options);
        // The library skips unreadable documents so the other maps can still open. An export must account for each expected id.
        var expected = selected.Count > 0
            ? selected
            : Require(await _mindmaps.ListAsync(cancellationToken).ConfigureAwait(false)).Select(m => m.Id).ToHashSet(StringComparer.Ordinal);
        var entries = Require(await _mindmaps.GetLibraryAsync(cancellationToken).ConfigureAwait(false));
        var allFolders = Require(await _mindmaps.GetFoldersAsync(cancellationToken).ConfigureAwait(false));
        var chosen = selected.Count > 0
            ? entries.Where(e => selected.Contains(e.Document.Id)).ToList()
            : entries.ToList();
        if (chosen.Count != expected.Count || !expected.SetEquals(chosen.Select(e => e.Document.Id)))
            throw new InvalidDataException("A mindmap selected for export could not be read.");

        var maps = new List<MapSnapshotDto>(chosen.Count);
        foreach (var entry in chosen)
        {
            cancellationToken.ThrowIfCancellationRequested();
            maps.Add(new MapSnapshotDto
            {
                Id = entry.Document.Id,
                FolderId = entry.FolderId,
                IsFavorite = entry.IsFavorite,
                Json = MindmapDocumentSerializer.Serialize(entry.Document),
            });
        }

        // A profile backup keeps the whole tree so empty folders survive a restore.
        var keepFolders = PackageFolderTree.KeepsWholeTree(context.Options)
            ? null
            : PackageFolderTree.Needed(allFolders, f => f.Id, f => f.ParentId,
                ResolveIds(context.Options, MnemoPayloadOptionKeys.MapFolderIds), chosen.Select(e => e.FolderId));
        var folders = (keepFolders is null ? allFolders : allFolders.Where(f => keepFolders.Contains(f.Id)).ToList())
            .Select(f => new FolderSnapshotDto { Id = f.Id, Name = f.Name, ParentId = f.ParentId, Order = f.Order })
            .ToList();

        var templates = await CollectUserTemplatesAsync(chosen, cancellationToken).ConfigureAwait(false);

        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
        {
            [DatabaseFileName] = BuildSqlite(maps, folders, templates),
        };
        AddImageAssets(files, chosen);

        return new MnemoPayloadExportData
        {
            ItemCount = maps.Count,
            SchemaVersion = PayloadSchemaVersion,
            Files = files,
        };
    }

    public async Task<MnemoPayloadImportResult> ImportAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        // Reading a newer format as this one would quietly drop whatever does not line up. Refusing leaves the package intact for a build that understands it.
        if (context.Entry.SchemaVersion > PayloadSchemaVersion)
        {
            var version = context.Entry.SchemaVersion;
            _logger.Warning("Mindmap", $"Refused a mindmaps payload in format {version}; this build reads up to {PayloadSchemaVersion}.");
            return new MnemoPayloadImportResult
            {
                Warnings = { TransferWarning.Of(
                    "MindmapPackageTooNew",
                    ("packageVersion", version.ToString(CultureInfo.InvariantCulture)),
                    ("supportedVersion", PayloadSchemaVersion.ToString(CultureInfo.InvariantCulture))) },
            };
        }

        if (!context.Files.TryGetValue(DatabaseFileName, out var bytes))
            return new MnemoPayloadImportResult { Warnings = { TransferWarning.Of("MindmapPayloadMissingFile") } };

        // A truncated or foreign database skips the mindmaps rather than failing the package.
        MindmapSnapshot snapshot;
        try
        {
            snapshot = ReadSqlite(bytes);
        }
        catch (Exception ex) when (ex is SqliteException or JsonException or InvalidDataException or IOException)
        {
            _logger.Warning("Mindmap", $"Mindmaps payload could not be read: {ex.Message}");
            return new MnemoPayloadImportResult
            {
                Warnings = { TransferWarning.Of("MindmapPayloadUnreadable") },
            };
        }

        var result = new MnemoPayloadImportResult();
        var policy = context.Options.ConflictPolicy;

        // An unknown set of local ids cannot safely be treated as an empty library, even for Keep Both.
        var listed = Require(await _mindmaps.ListAsync(cancellationToken).ConfigureAwait(false));
        var existingMapIds = listed.Select(m => m.Id).ToHashSet(StringComparer.Ordinal);
        var usedTitles = listed.Select(m => m.Title).ToHashSet(StringComparer.OrdinalIgnoreCase);

        // The trash keeps a deleted map's id taken. An incoming map under such an id gets a fresh id under any policy.
        var heldMapIds = await _trash.HeldMapIdsAsync(cancellationToken).ConfigureAwait(false);

        // Assets and templates restore first so map references resolve on arrival.
        await RestoreImageAssetsAsync(context.Files, cancellationToken).ConfigureAwait(false);
        await RestoreTemplatesAsync(snapshot.Templates, cancellationToken).ConfigureAwait(false);
        var target = await LiveTargetAsync(context.Options.PayloadOptions, cancellationToken).ConfigureAwait(false);
        var folderIdMap = await RestoreFoldersAsync(
            snapshot.Folders, policy, target, MnemoPackageKinds.IsBackup(context.Manifest.Kind), result, cancellationToken).ConfigureAwait(false);
        var packageFolderIds = new HashSet<string>(snapshot.Folders.Select(f => f.Id), StringComparer.Ordinal);

        var noteIds = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.Notes);
        var deckIds = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.FlashcardDecks);
        var cardIds = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.FlashcardCards);

        foreach (var map in snapshot.Maps)
        {
            cancellationToken.ThrowIfCancellationRequested();
            // One unreadable row costs the package that map and not the maps after it.
            MindmapDocument? document;
            try
            {
                document = MindmapDocumentSerializer.Deserialize(map.Json);
            }
            catch (Exception ex) when (ex is JsonException or NotSupportedException)
            {
                _logger.Warning("Mindmap", $"Mindmap '{map.Id}' in the package could not be read: {ex.Message}");
                document = null;
            }

            if (document is null)
            {
                result.Warnings.Add(TransferWarning.Of("MindmapDeserializeFailed"));
                continue;
            }

            document = PackageReferenceRewriter.RewriteMap(document, noteIds, deckIds, cardIds);

            var keepsPlace = false;
            if (heldMapIds.Contains(document.Id))
            {
                document = document with { Id = Guid.NewGuid().ToString() };
            }
            else if (existingMapIds.Contains(document.Id))
            {
                if (policy == ImportConflictPolicy.Skip)
                {
                    result.SkippedCount++;
                    continue;
                }

                if (policy == ImportConflictPolicy.KeepBoth)
                {
                    document = document with
                    {
                        Id = Guid.NewGuid().ToString(),
                        Title = ImportNaming.NextAvailableName(document.Title, usedTitles),
                    };
                    result.DuplicatedCount++;
                }
                // Replace keeps the id so the service stores it as the next revision. Into a folder it also keeps the map in place.
                keepsPlace = policy == ImportConflictPolicy.Replace && target is not null;
            }

            existingMapIds.Add(document.Id);
            usedTitles.Add(document.Title);

            var folderId = map.FolderId;
            var loose = string.IsNullOrWhiteSpace(folderId) || !packageFolderIds.Contains(folderId);
            if (keepsPlace)
                folderId = null;
            else if (loose && target is not null)
                folderId = target;
            else if (!string.IsNullOrWhiteSpace(folderId) && folderIdMap.TryGetValue(folderId, out var remapped))
                folderId = remapped;

            // Goes through the service so the per-map write gate applies.
            var stored = await _mindmaps.ReplaceAsync(document, cancellationToken).ConfigureAwait(false);

            if (!stored.IsSuccess || stored.Value is null)
            {
                result.Warnings.Add(stored.ErrorMessage is { } storeError
                    ? TransferWarning.Failed("MindmapImportFailed", storeError, ("mapTitle", document.Title))
                    : TransferWarning.Of("MindmapStoreFailedGeneric", ("mapTitle", document.Title)));
                continue;
            }

            if (!stored.Value.Success)
            {
                result.Warnings.Add(stored.Value.Error?.Message is { } validationError
                    ? TransferWarning.Failed("MindmapImportFailed", validationError, ("mapTitle", document.Title))
                    : TransferWarning.Of("MindmapValidationFailedGeneric", ("mapTitle", document.Title)));
                continue;
            }

            if (!string.IsNullOrWhiteSpace(folderId))
            {
                await _mindmaps.MoveToFolderAsync(document.Id, folderId, cancellationToken).ConfigureAwait(false);
            }

            // Replace keeps the id. A star the package does not have is removed too.
            if (map.IsFavorite || policy == ImportConflictPolicy.Replace)
                await _mindmaps.SetFavoriteAsync(document.Id, map.IsFavorite, cancellationToken).ConfigureAwait(false);

            result.ImportedCount++;
        }

        return result;
    }

    public async Task<MnemoPayloadEvidence> InspectAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        var evidence = new MnemoPayloadEvidence
        {
            PayloadType = PayloadType,
            PayloadVersion = context.Entry.SchemaVersion,
            SupportedPayloadVersion = PayloadSchemaVersion,
            CanRead = context.Entry.SchemaVersion <= PayloadSchemaVersion,
        };
        if (!evidence.CanRead || !context.Files.TryGetValue(DatabaseFileName, out var bytes))
            return evidence;

        var packaged = ReadSqlite(bytes).Maps.Select(m => m.Id).ToHashSet(StringComparer.Ordinal);
        evidence.InPackage = packaged.Count;
        var listed = Require(await _mindmaps.ListAsync(cancellationToken).ConfigureAwait(false));
        foreach (var map in listed)
        {
            if (packaged.Contains(map.Id))
                evidence.AlreadyHere++;
            else
                evidence.MissingFromPackage++;
        }

        evidence.NewHere = evidence.InPackage - evidence.AlreadyHere;
        evidence.ReplaceWouldDiscard = evidence.AlreadyHere;
        return evidence;
    }

    private static T Require<T>(Result<T> result) where T : class =>
        result.IsSuccess && result.Value is not null
            ? result.Value
            : throw new InvalidOperationException(result.ErrorMessage ?? "The mindmap library could not be read.", result.Exception);

    private static HashSet<string> ResolveSelectedMapIds(MnemoPackageExportOptions options) =>
        ResolveIds(options, MnemoPayloadOptionKeys.MapIds);

    private static HashSet<string> ResolveIds(MnemoPackageExportOptions options, string key)
    {
        if (!options.PayloadOptions.TryGetValue(key, out var value) || value is null)
            return new HashSet<string>(StringComparer.Ordinal);
        if (value is IEnumerable<string> ids)
            return new HashSet<string>(ids.Where(v => !string.IsNullOrWhiteSpace(v)), StringComparer.Ordinal);
        throw new ArgumentException($"Payload option '{key}' must be a collection of ids.", nameof(options));
    }

    private async Task<IReadOnlyList<StyleTemplate>> CollectUserTemplatesAsync(
        IReadOnlyList<MindmapLibraryEntry> chosen, CancellationToken cancellationToken)
    {
        var referenced = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in chosen)
        {
            AddIfPresent(referenced, entry.Document.Canvas.DefaultTemplateId);
            foreach (var cluster in entry.Document.Clusters)
                AddIfPresent(referenced, cluster.TemplateId);
        }

        if (referenced.Count == 0)
            return Array.Empty<StyleTemplate>();

        // The store holds only user templates because built-ins live in code and are referenced by id.
        var userTemplates = await _store.GetStyleTemplatesAsync(cancellationToken).ConfigureAwait(false);
        return userTemplates.Where(t => referenced.Contains(t.Id)).ToList();
    }

    private void AddImageAssets(IDictionary<string, byte[]> files, IReadOnlyList<MindmapLibraryEntry> chosen)
    {
        foreach (var entry in chosen)
        {
            foreach (var assetId in ReferencedAssetIds(entry.Document))
            {
                var path = LocateAsset(assetId);
                var fileName = Path.GetFileName(path ?? assetId);
                if (string.IsNullOrWhiteSpace(fileName))
                    continue;

                var key = AssetPrefix + fileName;
                if (files.ContainsKey(key))
                    continue;

                if (path is null)
                {
                    // A gone asset must never fail the export.
                    _logger.Warning("Mindmap", $"Skipping missing image asset '{assetId}' while exporting map '{entry.Document.Id}'.");
                    continue;
                }

                files[key] = File.ReadAllBytes(path);
            }
        }
    }

    private string? LocateAsset(string assetId)
    {
        if (Path.IsPathRooted(assetId))
            return File.Exists(assetId) ? assetId : null;

        // A managed id is one path segment. Anything else could let a hand-edited document pack a file from outside these directories.
        if (!string.Equals(assetId, Path.GetFileName(assetId), StringComparison.Ordinal))
            return null;

        var shared = Path.Combine(_images.Directory, assetId);
        if (File.Exists(shared))
            return shared;

        var owned = Path.Combine(MnemoAppPaths.GetMindmapAssetsDirectory(), assetId);
        if (File.Exists(owned))
            return owned;

        var legacy = Path.Combine(MnemoAppPaths.GetImagesDirectory(), assetId);
        return File.Exists(legacy) ? legacy : null;
    }

    private static IEnumerable<string> ReferencedAssetIds(MindmapDocument document)
    {
        foreach (var element in document.Elements)
        {
            var assetId = element.Content switch
            {
                CanvasImageContent canvas => canvas.AssetId,
                ImageContent image => image.AssetId,
                _ => null,
            };
            if (!string.IsNullOrWhiteSpace(assetId))
                yield return assetId;
        }
    }

    private async Task RestoreTemplatesAsync(IReadOnlyList<StyleTemplate> templates, CancellationToken cancellationToken)
    {
        if (templates.Count == 0)
            return;

        var existing = new HashSet<string>(
            (await _store.GetStyleTemplatesAsync(cancellationToken).ConfigureAwait(false)).Select(t => t.Id),
            StringComparer.Ordinal);

        foreach (var template in templates)
        {
            cancellationToken.ThrowIfCancellationRequested();
            // Ids are kept so a document's template cascade resolves. A local template with the same id wins.
            if (!existing.Add(template.Id))
                continue;
            await _store.SaveStyleTemplateAsync(template, cancellationToken).ConfigureAwait(false);
        }
    }

    private async Task<Dictionary<string, string>> RestoreFoldersAsync(
        IReadOnlyList<FolderSnapshotDto> folders,
        ImportConflictPolicy policy,
        string? target,
        bool isBackup,
        MnemoPayloadImportResult result,
        CancellationToken cancellationToken)
    {
        if (folders.Count == 0)
            return new Dictionary<string, string>(StringComparer.Ordinal);

        var live = Require(await _mindmaps.GetFoldersAsync(cancellationToken).ConfigureAwait(false));

        // A folder held by the trash refuses writes. Maps filed under it would vanish so the package folder takes a fresh id.
        var heldIds = await _trash.HeldFolderIdsAsync(cancellationToken).ConfigureAwait(false);

        var plan = PackageFolderTree.PlanImport(
            folders.Where(f => !string.IsNullOrWhiteSpace(f.Id)).ToList(),
            f => f.Id,
            f => f.ParentId,
            f => f.Name,
            [.. live.Select(f => new LiveFolder(f.Id, f.ParentId, f.Name))],
            heldIds,
            target,
            policy,
            () => Guid.NewGuid().ToString());

        // Only a backup reports folders that lost their parent.
        if (isBackup)
        {
            foreach (var folder in plan.RootedAtTop)
                result.Warnings.Add(TransferWarning.Of("MindmapFolderRestoredAtRoot", ("folderName", folder.Name)));
        }

        foreach (var row in plan.Rows)
        {
            cancellationToken.ThrowIfCancellationRequested();

            await _mindmaps.SaveFolderAsync(new MindmapFolder(row.FinalId, row.Source.Name, row.ParentId, row.Source.Order), cancellationToken).ConfigureAwait(false);
        }

        return new Dictionary<string, string>(plan.IdMap, StringComparer.Ordinal);
    }

    private async Task<string?> LiveTargetAsync(IReadOnlyDictionary<string, object?> options, CancellationToken cancellationToken)
    {
        if (ImportExportOptionKeys.GetStringOption(options, MnemoPayloadOptionKeys.MapTargetFolderId) is not { } target)
            return null;
        var folders = Require(await _mindmaps.GetFoldersAsync(cancellationToken).ConfigureAwait(false));
        return folders.Any(f => f.Id == target) ? target : null;
    }

    private async Task RestoreImageAssetsAsync(IReadOnlyDictionary<string, byte[]> files, CancellationToken cancellationToken)
    {
        string? assetsDirectory = null;
        foreach (var pair in files)
        {
            if (!pair.Key.StartsWith(AssetPrefix, StringComparison.OrdinalIgnoreCase))
                continue;

            var fileName = Path.GetFileName(pair.Key.Replace('\\', '/'));
            if (string.IsNullOrWhiteSpace(fileName))
                continue;

            if (await _images.RestoreAsync(fileName, pair.Value, cancellationToken).ConfigureAwait(false))
                continue;

            // A file already under this name is the same file and is skipped.
            if (LocateAsset(fileName) is not null)
                continue;

            if (assetsDirectory is null)
            {
                assetsDirectory = MnemoAppPaths.GetMindmapAssetsDirectory();
                Directory.CreateDirectory(assetsDirectory);
            }

            File.WriteAllBytes(Path.Combine(assetsDirectory, fileName), pair.Value);
        }
    }

    private static void AddIfPresent(HashSet<string> set, string? id)
    {
        if (!string.IsNullOrWhiteSpace(id))
            set.Add(id);
    }

    private static byte[] BuildSqlite(
        IReadOnlyList<MapSnapshotDto> maps,
        IReadOnlyList<FolderSnapshotDto> folders,
        IReadOnlyList<StyleTemplate> templates)
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-mindmaps-{Guid.NewGuid():N}.db");
        try
        {
            // Pooling is off so the temp file is released on dispose rather than by a pool clear that would disrupt other stores.
            using (var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False"))
            {
                connection.Open();
                using (var create = connection.CreateCommand())
                {
                    create.CommandText = """
                                         CREATE TABLE IF NOT EXISTS Maps (
                                             MapId TEXT PRIMARY KEY,
                                             FolderId TEXT NULL,
                                             IsFavorite INTEGER NOT NULL DEFAULT 0,
                                             Json TEXT NOT NULL
                                         );
                                         CREATE TABLE IF NOT EXISTS Folders (
                                             FolderId TEXT PRIMARY KEY,
                                             Json TEXT NOT NULL
                                         );
                                         CREATE TABLE IF NOT EXISTS Templates (
                                             TemplateId TEXT PRIMARY KEY,
                                             Json TEXT NOT NULL
                                         );
                                         """;
                    create.ExecuteNonQuery();
                }

                using var tx = connection.BeginTransaction();
                foreach (var map in maps)
                {
                    using var insert = connection.CreateCommand();
                    insert.Transaction = tx;
                    insert.CommandText = "INSERT OR REPLACE INTO Maps (MapId, FolderId, IsFavorite, Json) VALUES ($id, $folder, $favorite, $json)";
                    insert.Parameters.AddWithValue("$id", map.Id);
                    insert.Parameters.AddWithValue("$folder", (object?)map.FolderId ?? DBNull.Value);
                    insert.Parameters.AddWithValue("$favorite", map.IsFavorite ? 1 : 0);
                    insert.Parameters.AddWithValue("$json", map.Json);
                    insert.ExecuteNonQuery();
                }

                foreach (var folder in folders)
                {
                    using var insert = connection.CreateCommand();
                    insert.Transaction = tx;
                    insert.CommandText = "INSERT OR REPLACE INTO Folders (FolderId, Json) VALUES ($id, $json)";
                    insert.Parameters.AddWithValue("$id", folder.Id);
                    insert.Parameters.AddWithValue("$json", JsonSerializer.Serialize(folder, MindmapDocumentSerializer.Options));
                    insert.ExecuteNonQuery();
                }

                foreach (var template in templates)
                {
                    using var insert = connection.CreateCommand();
                    insert.Transaction = tx;
                    insert.CommandText = "INSERT OR REPLACE INTO Templates (TemplateId, Json) VALUES ($id, $json)";
                    insert.Parameters.AddWithValue("$id", template.Id);
                    insert.Parameters.AddWithValue("$json", JsonSerializer.Serialize(template, MindmapDocumentSerializer.Options));
                    insert.ExecuteNonQuery();
                }

                tx.Commit();
            }

            return File.ReadAllBytes(tempPath);
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch (IOException) { }
            }
        }
    }

    private MindmapSnapshot ReadSqlite(byte[] dbBytes)
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-mindmaps-import-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(tempPath, dbBytes);
            var snapshot = new MindmapSnapshot();
            using var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False");
            connection.Open();

            using (var cmd = connection.CreateCommand())
            {
                // Packages written before maps had favourites have no IsFavorite column.
                var hasFavorite = HasColumn(connection, "Maps", "IsFavorite");
                cmd.CommandText = hasFavorite
                    ? "SELECT MapId, FolderId, Json, IsFavorite FROM Maps"
                    : "SELECT MapId, FolderId, Json FROM Maps";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    snapshot.Maps.Add(new MapSnapshotDto
                    {
                        Id = reader.GetString(0),
                        FolderId = reader.IsDBNull(1) ? null : reader.GetString(1),
                        Json = reader.GetString(2),
                        IsFavorite = hasFavorite && !reader.IsDBNull(3) && reader.GetInt64(3) != 0,
                    });
                }
            }

            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "SELECT Json FROM Folders";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    var folder = JsonSerializer.Deserialize<FolderSnapshotDto>(reader.GetString(0), MindmapDocumentSerializer.Options);
                    if (folder is not null)
                        snapshot.Folders.Add(folder);
                }
            }

            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "SELECT Json FROM Templates";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    var template = JsonSerializer.Deserialize<StyleTemplate>(reader.GetString(0), MindmapDocumentSerializer.Options);
                    if (template is not null)
                        snapshot.Templates.Add(template);
                }
            }

            return snapshot;
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch (IOException) { }
            }
        }
    }

    private static bool HasColumn(SqliteConnection connection, string table, string column)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = $"SELECT 1 FROM pragma_table_info('{table}') WHERE name = $column";
        cmd.Parameters.AddWithValue("$column", column);
        return cmd.ExecuteScalar() is not null;
    }

    private sealed class MindmapSnapshot
    {
        public List<MapSnapshotDto> Maps { get; } = new();

        public List<FolderSnapshotDto> Folders { get; } = new();

        public List<StyleTemplate> Templates { get; } = new();
    }

    private sealed class MapSnapshotDto
    {
        public string Id { get; set; } = string.Empty;

        public string? FolderId { get; set; }

        public bool IsFavorite { get; set; }

        public string Json { get; set; } = string.Empty;
    }

    private sealed class FolderSnapshotDto
    {
        public string Id { get; set; } = string.Empty;

        public string Name { get; set; } = string.Empty;

        public string? ParentId { get; set; }

        public int Order { get; set; }
    }
}
