using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

public sealed class NotesMnemoPayloadHandler : IMnemoPayloadHandler, IMnemoPayloadInspector
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private const int PayloadSchemaVersion = 1;

    private readonly INoteService _noteService;
    private readonly INoteFolderService _folderService;
    private readonly INoteTrashStore? _trash;
    private readonly SharedImageStore _images;
    private readonly IDatabaseStore? _databases;
    private readonly IDatabaseImportPolicy? _databaseImport;

    /// <summary>
    /// A null trash means nothing can be held. A null database store leaves database blocks as they are. A null
    /// import policy means the package's databases come in.
    /// </summary>
    public NotesMnemoPayloadHandler(
        INoteService noteService,
        INoteFolderService folderService,
        SharedImageStore images,
        INoteTrashStore? trash = null,
        IDatabaseStore? databases = null,
        IDatabaseImportPolicy? databaseImport = null)
    {
        _noteService = noteService;
        _folderService = folderService;
        _images = images;
        _trash = trash;
        _databases = databases;
        _databaseImport = databaseImport;
    }

    public string PayloadType => "notes";

    public async Task<MnemoPayloadExportData> ExportAsync(MnemoPayloadExportContext context, CancellationToken cancellationToken = default)
    {
        var notes = (await _noteService.GetAllNotesAsync().ConfigureAwait(false)).ToList();
        var folders = (await _folderService.GetAllFoldersAsync().ConfigureAwait(false)).ToList();
        var selectedNoteIds = ResolveIds(context.Options.PayloadOptions, MnemoPayloadOptionKeys.NoteIds);
        if (selectedNoteIds.Count > 0)
        {
            notes = notes.Where(n => selectedNoteIds.Contains(n.NoteId)).ToList();
        }

        // A profile backup keeps the whole tree so empty folders survive a restore.
        if (!PackageFolderTree.KeepsWholeTree(context.Options))
        {
            var keep = PackageFolderTree.Needed(folders, f => f.FolderId, f => f.ParentId,
                ResolveIds(context.Options.PayloadOptions, MnemoPayloadOptionKeys.FolderIds),
                notes.Select(n => n.FolderId));
            folders = folders.Where(f => keep.Contains(f.FolderId)).ToList();
        }
        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        files["notes.db"] = BuildNotesSqlite(notes, folders);
        AddImageAssets(files, notes, _images.Directory);

        return new MnemoPayloadExportData
        {
            ItemCount = notes.Count,
            SchemaVersion = PayloadSchemaVersion,
            Files = files
        };
    }

    public async Task<MnemoPayloadImportResult> ImportAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        if (!context.Files.TryGetValue("notes.db", out var bytes))
            return new MnemoPayloadImportResult { Warnings = { TransferWarning.Of("NotesPayloadMissingFile") } };

        var snapshot = ReadNotesSqlite(bytes);
        var existingNotes = (await _noteService.GetAllNotesAsync().ConfigureAwait(false)).ToDictionary(n => n.NoteId, StringComparer.Ordinal);
        var existingFolders = (await _folderService.GetAllFoldersAsync().ConfigureAwait(false)).ToDictionary(f => f.FolderId, StringComparer.Ordinal);

        var folderIdMap = new Dictionary<string, string>(StringComparer.Ordinal);
        var result = new MnemoPayloadImportResult();
        var policy = context.Options.ConflictPolicy;
        var usedTitles = new HashSet<string>(existingNotes.Values.Select(n => n.Title), StringComparer.OrdinalIgnoreCase);

        // The trash keeps deleted ids taken. An incoming item under a held id gets a fresh id under any policy.
        var heldNoteIds = await HeldIdsAsync(t => t.HeldNoteIdsAsync(cancellationToken)).ConfigureAwait(false);
        var heldFolderIds = await HeldIdsAsync(t => t.HeldFolderIdsAsync(cancellationToken)).ConfigureAwait(false);

        // An import into a folder never moves what is already there. Only KeepBoth files a copy under the destination when that folder lies outside it.
        var targetFolderId = ImportExportOptionKeys.GetStringOption(context.Options.PayloadOptions, MnemoPayloadOptionKeys.TargetFolderId);

        // Same-name joins only see folders that existed before this import so package folders that share a name stay separate.
        var plan = PackageFolderTree.PlanImport(
            snapshot.Folders,
            f => f.FolderId,
            f => f.ParentId,
            f => f.Name,
            [.. existingFolders.Values.Select(f => new LiveFolder(f.FolderId, f.ParentId, f.Name))],
            heldFolderIds.Keys.ToHashSet(StringComparer.Ordinal),
            targetFolderId,
            policy,
            () => Guid.NewGuid().ToString());
        foreach (var (packageId, finalId) in plan.IdMap)
            folderIdMap[packageId] = finalId;

        foreach (var row in plan.Rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var imported = CloneFolder(row.Source);
            imported.FolderId = row.FinalId;
            imported.ParentId = row.ParentId;

            var save = await _folderService.SaveFolderAsync(imported).ConfigureAwait(false);
            if (!save.IsSuccess)
                result.Warnings.Add(TransferWarning.Failed("NoteFolderImportFailed", save.ErrorMessage, ("folderName", row.Source.Name)));
        }

        // Every note id is settled before any is written so a reference to another note follows it whichever is stored first.
        var packageFolderIds = new HashSet<string>(snapshot.Folders.Select(f => f.FolderId), StringComparer.Ordinal);
        var packageNoteIds = new HashSet<string>(snapshot.Notes.Select(n => n.NoteId), StringComparer.Ordinal);
        var planned = new List<(Note Source, Note Imported)>(snapshot.Notes.Count);
        var noteIdMap = new Dictionary<string, string>(StringComparer.Ordinal);
        var hosts = await DatabaseHostsAsync(policy == ImportConflictPolicy.Replace ? heldNoteIds : null, cancellationToken).ConfigureAwait(false);
        // A row of a database in the trash stays there unchanged and the imported note with its id gets a new one.
        // The rows come back too when a replace takes a deleted database out of the trash.
        var trashedRows = _databases is null
            ? new Dictionary<string, string>()
            : await _databases.ListTrashedRowIdsAsync(cancellationToken).ConfigureAwait(false);
        // A copy of a row goes into a copy of its database. No other row there has its name so it keeps its title.
        // This needs the package's databases and the row's host note to be imported too.
        var rowsHere = hosts is not null
                       && policy == ImportConflictPolicy.KeepBoth
                       && (_databaseImport is null || await _databaseImport.IsOpenAsync(cancellationToken).ConfigureAwait(false))
            ? await _databases!.ListRowDatabaseIdsAsync(cancellationToken).ConfigureAwait(false)
            : null;
        foreach (var note in snapshot.Notes)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var imported = CloneNote(note);
            var keepsPlace = false;
            if (heldNoteIds.ContainsKey(imported.NoteId)
                || (trashedRows.TryGetValue(imported.NoteId, out var trashedPage)
                    && !(policy == ImportConflictPolicy.Replace && DatabaseHolder.IsHolder(trashedPage))))
            {
                imported.NoteId = Guid.NewGuid().ToString();
            }
            else if (existingNotes.TryGetValue(imported.NoteId, out var existing))
            {
                if (policy == ImportConflictPolicy.Skip)
                {
                    result.SkippedCount++;
                    continue;
                }

                if (policy == ImportConflictPolicy.KeepBoth)
                {
                    imported.NoteId = Guid.NewGuid().ToString();
                    var copiedRow = rowsHere is not null
                                    && rowsHere.ContainsKey(existing.NoteId)
                                    && !string.IsNullOrWhiteSpace(note.ParentNoteId)
                                    && packageNoteIds.Contains(note.ParentNoteId);
                    if (!copiedRow)
                        imported.Title = ImportNaming.NextAvailableName(imported.Title, usedTitles);
                    result.DuplicatedCount++;
                }
                else if (targetFolderId is not null)
                {
                    imported.FolderId = existing.FolderId;
                    keepsPlace = true;
                }
            }

            usedTitles.Add(imported.Title);
            var loose = (string.IsNullOrWhiteSpace(note.FolderId) || !packageFolderIds.Contains(note.FolderId))
                        && (string.IsNullOrWhiteSpace(note.ParentNoteId) || !packageNoteIds.Contains(note.ParentNoteId));
            if (!keepsPlace)
            {
                if (loose && targetFolderId is not null)
                    imported.FolderId = targetFolderId;
                else if (!string.IsNullOrWhiteSpace(imported.FolderId) && folderIdMap.TryGetValue(imported.FolderId, out var remappedFolder))
                    imported.FolderId = remappedFolder;
            }

            if (!string.Equals(imported.NoteId, note.NoteId, StringComparison.Ordinal))
                noteIdMap[note.NoteId] = imported.NoteId;
            planned.Add((note, imported));
        }

        var databaseIds = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (note, imported) in planned)
        {
            cancellationToken.ThrowIfCancellationRequested();
            PackageReferenceRewriter.RewriteNote(imported, noteIdMap);
            var decided = hosts is null ? [] : DecideDatabaseIds(note, imported, hosts, databaseIds);

            var save = await _noteService.SaveNoteAsync(imported).ConfigureAwait(false);
            if (!save.IsSuccess)
            {
                result.Warnings.Add(TransferWarning.Failed("NoteImportFailed", save.ErrorMessage, ("noteTitle", note.Title)));
                continue;
            }

            // Recorded only after a successful save so a remap never points at a note that was not written.
            result.Remap(MnemoIdKinds.Notes, note.NoteId, imported.NoteId);
            foreach (var (from, to) in decided)
                PublishDatabaseId(result, from, to);
            result.ImportedCount++;
        }

        await RestoreImageAssetsAsync(context.Files, cancellationToken).ConfigureAwait(false);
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
        if (!evidence.CanRead || !context.Files.TryGetValue("notes.db", out var bytes))
            return evidence;

        var packaged = ReadNotesSqlite(bytes).Notes.Select(n => n.NoteId).ToHashSet(StringComparer.Ordinal);
        evidence.InPackage = packaged.Count;
        foreach (var note in await _noteService.GetAllNoteSummariesAsync().ConfigureAwait(false))
        {
            if (packaged.Contains(note.NoteId))
                evidence.AlreadyHere++;
            else
                evidence.MissingFromPackage++;
        }

        evidence.NewHere = evidence.InPackage - evidence.AlreadyHere;
        evidence.ReplaceWouldDiscard = evidence.AlreadyHere;
        return evidence;
    }

    /// <summary>
    /// The host note id of every database here by database id. Null when there is no database store. A database that
    /// was deleted on its own is left out when its page is in <paramref name="heldNoteIds"/>. A replace then takes it
    /// out of the trash.
    /// </summary>
    private async Task<IReadOnlyDictionary<string, string>?> DatabaseHostsAsync(IReadOnlyDictionary<string, string>? heldNoteIds, CancellationToken cancellationToken)
    {
        if (_databases is null)
            return null;
        var all = await _databases.ListAsync(cancellationToken).ConfigureAwait(false);
        return all
            .Where(d => !DatabaseHolder.IsHolder(d.HostNoteId) || heldNoteIds?.ContainsKey(d.HostNoteId) != true)
            .ToDictionary(d => d.Id, d => d.HostNoteId, StringComparer.Ordinal);
    }

    /// <summary>
    /// Chooses the id of each database whose block the note holds and points the block at it. A database keeps its id
    /// when its host keeps its id and the id is unknown here or already hosted by that note. A replace then updates
    /// it in place. Otherwise it gets a new id so it never overwrites the database of another note. When two notes
    /// name a database the first one decides.
    /// </summary>
    private static List<(string From, string To)> DecideDatabaseIds(
        Note source,
        Note imported,
        IReadOnlyDictionary<string, string> hosts,
        Dictionary<string, string> decided)
    {
        var mine = new List<(string From, string To)>();
        var keepsId = string.Equals(source.NoteId, imported.NoteId, StringComparison.Ordinal);
        RewriteDatabaseBlocks(imported.Blocks, id =>
        {
            if (decided.TryGetValue(id, out var settled))
                return settled;
            var keep = keepsId && (!hosts.TryGetValue(id, out var host) || string.Equals(host, source.NoteId, StringComparison.Ordinal));
            var next = keep ? id : Guid.NewGuid().ToString();
            decided[id] = next;
            mine.Add((id, next));
            return next;
        });
        return mine;
    }

    private static void RewriteDatabaseBlocks(List<Block>? blocks, Func<string, string> settle)
    {
        if (blocks is null)
            return;
        foreach (var block in blocks)
        {
            if (block.Payload is DatabasePayload database && !string.IsNullOrEmpty(database.DatabaseId))
            {
                var next = settle(database.DatabaseId);
                if (!string.Equals(next, database.DatabaseId, StringComparison.Ordinal))
                    block.Payload = database with { DatabaseId = next };
            }

            RewriteDatabaseBlocks(block.Children, settle);
        }
    }

    /// <summary>
    /// Lists the id even when it stays the same because the databases payload only imports what is listed.
    /// </summary>
    private static void PublishDatabaseId(MnemoPayloadImportResult result, string from, string to)
    {
        if (!result.RemappedIds.TryGetValue(MnemoIdKinds.Databases, out var ids))
            result.RemappedIds[MnemoIdKinds.Databases] = ids = new Dictionary<string, string>(StringComparer.Ordinal);
        ids[from] = to;
    }

    private async Task<IReadOnlyDictionary<string, string>> HeldIdsAsync(
        Func<INoteTrashStore, Task<IReadOnlyDictionary<string, string>>> read) =>
        _trash is null
            ? new Dictionary<string, string>(StringComparer.Ordinal)
            : await read(_trash).ConfigureAwait(false);

    private static HashSet<string> ResolveIds(IReadOnlyDictionary<string, object?> options, string key)
    {
        if (!options.TryGetValue(key, out var value) || value is null)
            return new HashSet<string>(StringComparer.Ordinal);
        if (value is IEnumerable<string> ids)
            return new HashSet<string>(ids.Where(v => !string.IsNullOrWhiteSpace(v)), StringComparer.Ordinal);
        throw new ArgumentException($"Payload option '{key}' must be a collection of ids.", nameof(options));
    }

    private static Note CloneNote(Note note)
    {
        var json = JsonSerializer.Serialize(note, JsonOptions);
        return JsonSerializer.Deserialize<Note>(json, JsonOptions) ?? new Note();
    }

    private static NoteFolder CloneFolder(NoteFolder folder)
    {
        return new NoteFolder
        {
            FolderId = folder.FolderId,
            Name = folder.Name,
            ParentId = folder.ParentId,
            Order = folder.Order
        };
    }

    private static byte[] BuildNotesSqlite(IReadOnlyList<Note> notes, IReadOnlyList<NoteFolder> folders)
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-notes-{Guid.NewGuid():N}.db");
        try
        {
            // Pooling is off so the temp file is released on dispose rather than by a pool clear that would disrupt other stores.
            using (var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False"))
            {
                connection.Open();
                using var cmd = connection.CreateCommand();
                cmd.CommandText = """
                                  CREATE TABLE IF NOT EXISTS Notes (
                                      NoteId TEXT PRIMARY KEY,
                                      Json TEXT NOT NULL
                                  );
                                  CREATE TABLE IF NOT EXISTS Folders (
                                      FolderId TEXT PRIMARY KEY,
                                      Json TEXT NOT NULL
                                  );
                                  """;
                cmd.ExecuteNonQuery();

                using var tx = connection.BeginTransaction();
                foreach (var note in notes)
                {
                    using var insert = connection.CreateCommand();
                    insert.Transaction = tx;
                    insert.CommandText = "INSERT OR REPLACE INTO Notes (NoteId, Json) VALUES ($id, $json)";
                    insert.Parameters.AddWithValue("$id", note.NoteId);
                    insert.Parameters.AddWithValue("$json", JsonSerializer.Serialize(note, JsonOptions));
                    insert.ExecuteNonQuery();
                }

                foreach (var folder in folders)
                {
                    using var insert = connection.CreateCommand();
                    insert.Transaction = tx;
                    insert.CommandText = "INSERT OR REPLACE INTO Folders (FolderId, Json) VALUES ($id, $json)";
                    insert.Parameters.AddWithValue("$id", folder.FolderId);
                    insert.Parameters.AddWithValue("$json", JsonSerializer.Serialize(folder, JsonOptions));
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

    private static NoteSnapshot ReadNotesSqlite(byte[] dbBytes)
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"mnemo-notes-import-{Guid.NewGuid():N}.db");
        try
        {
            File.WriteAllBytes(tempPath, dbBytes);
            var snapshot = new NoteSnapshot();
            // Pooling is off so the temp file can be deleted as soon as this connection is disposed.
            using var connection = new SqliteConnection($"Data Source={tempPath};Pooling=False");
            connection.Open();

            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "SELECT Json FROM Notes";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    var note = JsonSerializer.Deserialize<Note>(reader.GetString(0), JsonOptions);
                    if (note != null)
                        snapshot.Notes.Add(note);
                }
            }

            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "SELECT Json FROM Folders";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    var folder = JsonSerializer.Deserialize<NoteFolder>(reader.GetString(0), JsonOptions);
                    if (folder != null)
                        snapshot.Folders.Add(folder);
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

    private const string AttachmentPrefix = "attachment:";

    private const string CoverAssetPrefix = "asset:";

    private const string NoteAssetsArchivePrefix = "assets/note-assets/";

    private const string LegacyImagesArchivePrefix = "assets/images/";

    private static void AddImageAssets(IDictionary<string, byte[]> files, IReadOnlyList<Note> notes, string sharedDir)
    {
        var references = new HashSet<string>(StringComparer.Ordinal);
        foreach (var note in notes)
            CollectNoteReferences(note, references);
        if (references.Count == 0)
            return;

        var dirs = new AssetDirectories(sharedDir, MnemoAppPaths.GetNoteAssetsDirectory(), MnemoAppPaths.GetImagesDirectory());

        foreach (var reference in references)
        {
            if (ResolveAssetFile(reference, dirs) is not { } asset)
                continue;
            // Two references can resolve to one file and the first write is kept.
            if (!files.ContainsKey(asset.ArchivePath))
                files[asset.ArchivePath] = File.ReadAllBytes(asset.SourcePath);
        }
    }

    /// A field missed here would export a live reference with no file behind it.
    private static void CollectNoteReferences(Note note, HashSet<string> into)
    {
        CollectImageReferences(note.Blocks, into);
        if (CoverAssetId(note.Cover) is { } cover)
            into.Add(cover);
    }

    private static string? CoverAssetId(string? cover)
    {
        if (cover is null || !cover.StartsWith(CoverAssetPrefix, StringComparison.OrdinalIgnoreCase))
            return null;
        var id = cover[CoverAssetPrefix.Length..];
        return string.IsNullOrWhiteSpace(id) ? null : id;
    }

    private static void CollectImageReferences(IReadOnlyList<Block>? blocks, HashSet<string> into)
    {
        if (blocks is null)
            return;

        foreach (var block in blocks)
        {
            if (block.Payload is ImagePayload image && !string.IsNullOrWhiteSpace(image.Path))
                into.Add(image.Path!);
            CollectImageReferences(block.Children, into);
        }
    }

    private static ResolvedAsset? ResolveAssetFile(string reference, AssetDirectories dirs)
    {
        var path = reference.Trim();
        if (path.Length == 0)
            return null;

        // The attachment form is the oldest shape so it resolves by file name or bare guid.
        if (path.StartsWith(AttachmentPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var rest = path[AttachmentPrefix.Length..];
            var end = rest.IndexOf(':');
            var guid = end >= 0 ? rest[..end] : rest;
            var name = end >= 0 ? rest[(end + 1)..] : string.Empty;
            return FindByFileName(name, dirs)
                ?? FindByGuidStem(guid, dirs);
        }

        if (MnemoAppPaths.IsStoredAbsolutePath(path))
        {
            if (MnemoAppPaths.IsPathUnderNoteAssetsDirectory(path) && File.Exists(path))
                return new ResolvedAsset(path, NoteAssetsArchivePrefix + Path.GetFileName(path));
            if (MnemoAppPaths.IsPathUnderImagesDirectory(path) && File.Exists(path))
                return new ResolvedAsset(path, LegacyImagesArchivePrefix + Path.GetFileName(path));

            return MnemoAppPaths.ResolveStoredImagePath(path, dirs.Images, dirs.NoteAssets) is { } moved
                ? new ResolvedAsset(moved, (MnemoAppPaths.IsPathUnder(moved, dirs.NoteAssets) ? NoteAssetsArchivePrefix : LegacyImagesArchivePrefix) + Path.GetFileName(moved))
                : null;
        }

        if (path.Contains('/') || path.Contains('\\') || path.Contains(':'))
            return null;

        return FindByFileName(path, dirs);
    }

    private static ResolvedAsset? FindByFileName(string? name, AssetDirectories dirs)
    {
        if (string.IsNullOrWhiteSpace(name))
            return null;

        var fileName = Path.GetFileName(name);
        if (string.IsNullOrWhiteSpace(fileName))
            return null;

        var shared = Path.Combine(dirs.Shared, fileName);
        if (File.Exists(shared))
            return new ResolvedAsset(shared, NoteAssetsArchivePrefix + fileName);

        var managed = Path.Combine(dirs.NoteAssets, fileName);
        if (File.Exists(managed))
            return new ResolvedAsset(managed, NoteAssetsArchivePrefix + fileName);

        var legacy = Path.Combine(dirs.Images, fileName);
        if (File.Exists(legacy))
            return new ResolvedAsset(legacy, LegacyImagesArchivePrefix + fileName);

        return null;
    }

    private static ResolvedAsset? FindByGuidStem(string guid, AssetDirectories dirs)
    {
        if (string.IsNullOrWhiteSpace(guid))
            return null;

        var managed = FindFileByStem(dirs.NoteAssets, guid);
        if (managed != null)
            return new ResolvedAsset(managed, NoteAssetsArchivePrefix + Path.GetFileName(managed));

        var legacy = FindFileByStem(dirs.Images, guid);
        if (legacy != null)
            return new ResolvedAsset(legacy, LegacyImagesArchivePrefix + Path.GetFileName(legacy));

        return null;
    }

    private static string? FindFileByStem(string dir, string guid)
    {
        if (!Directory.Exists(dir))
            return null;

        foreach (var file in Directory.EnumerateFiles(dir, "*", SearchOption.TopDirectoryOnly))
        {
            var name = Path.GetFileName(file);
            if (string.Equals(name, guid, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(Path.GetFileNameWithoutExtension(file), guid, StringComparison.OrdinalIgnoreCase))
            {
                return file;
            }
        }

        return null;
    }

    private async Task RestoreImageAssetsAsync(IReadOnlyDictionary<string, byte[]> files, CancellationToken cancellationToken)
    {
        await RestoreArchivePrefixAsync(files, NoteAssetsArchivePrefix, MnemoAppPaths.GetNoteAssetsDirectory(), cancellationToken).ConfigureAwait(false);
        await RestoreArchivePrefixAsync(files, LegacyImagesArchivePrefix, MnemoAppPaths.GetImagesDirectory(), cancellationToken).ConfigureAwait(false);
    }

    private async Task RestoreArchivePrefixAsync(IReadOnlyDictionary<string, byte[]> files, string prefix, string targetDir, CancellationToken cancellationToken)
    {
        foreach (var pair in files.Where(p => p.Key.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)))
        {
            var fileName = Path.GetFileName(pair.Key.Replace('\\', '/'));
            if (string.IsNullOrWhiteSpace(fileName))
                continue;
            if (await _images.RestoreAsync(fileName, pair.Value, cancellationToken).ConfigureAwait(false))
                continue;
            // A restore never overwrites a file this machine's notes already point at.
            Directory.CreateDirectory(targetDir);
            var target = Path.Combine(targetDir, fileName);
            if (!File.Exists(target))
                File.WriteAllBytes(target, pair.Value);
        }
    }

    private readonly record struct ResolvedAsset(string SourcePath, string ArchivePath);

    private readonly record struct AssetDirectories(string Shared, string NoteAssets, string Images);

    private sealed class NoteSnapshot
    {
        public List<Note> Notes { get; set; } = new();

        public List<NoteFolder> Folders { get; set; } = new();
    }
}
