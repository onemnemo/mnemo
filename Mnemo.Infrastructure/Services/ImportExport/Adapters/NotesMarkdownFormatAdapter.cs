using System.Text;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Export;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Markdown;
using Mnemo.Infrastructure.Services.Notes.Trash;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters;

public sealed class NotesMarkdownFormatAdapter : IContentFormatAdapter
{
    private readonly INoteService _noteService;
    private readonly ITrashService _trash;

    private readonly IImageAssetService _images;

    private readonly IDatabaseStore? _databases;

    private readonly ILocalizationService? _localization;

    public NotesMarkdownFormatAdapter(
        INoteService noteService,
        ITrashService trash,
        IImageAssetService images,
        IDatabaseStore? databases = null,
        ILocalizationService? localization = null)
    {
        _noteService = noteService;
        _trash = trash;
        _images = images;
        _databases = databases;
        _localization = localization;
    }

    public string ContentType => "notes";

    public string FormatId => "notes.markdown";

    public string DisplayName => "Markdown (.md)";

    public IReadOnlyList<string> Extensions => [".md"];

    public bool SupportsImport => true;

    public bool SupportsExport => true;

    public Task<ImportExportPreview> PreviewImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new ImportExportPreview
        {
            CanImport = true,
            ContentType = ContentType,
            FormatId = FormatId,
            DiscoveredCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = 1 }
        });
    }

    public async Task<ImportExportResult> ImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default)
    {
        var markdown = MarkdownFrontMatter.Strip(await File.ReadAllTextAsync(request.FilePath, cancellationToken).ConfigureAwait(false));
        var fileTitle = Path.GetFileNameWithoutExtension(request.FilePath);
        var title = string.IsNullOrWhiteSpace(fileTitle) ? "Imported Note" : fileTitle;
        var policy = ImportExportOptionKeys.GetConflictPolicy(request.Options);
        var targetFolderId = ImportExportOptionKeys.GetStringOption(request.Options, ImportExportOptionKeys.TargetFolderId);

        var existingNotes = await _noteService.GetAllNoteSummariesAsync().ConfigureAwait(false);
        // Markdown has no note ids. Match titles only among sidebar notes in the destination
        // folder. Null denotes the root.
        var candidates = existingNotes
            .Where(n => string.IsNullOrEmpty(n.ParentNoteId)
                && string.Equals(n.FolderId, targetFolderId, StringComparison.Ordinal))
            .ToList();
        var conflicting = candidates.FirstOrDefault(n => string.Equals(n.Title, title, StringComparison.OrdinalIgnoreCase));

        if (conflicting != null && policy == ImportConflictPolicy.Skip)
        {
            return new ImportExportResult
            {
                Success = true,
                ContentType = ContentType,
                FormatId = FormatId,
                ProcessedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = 0, ["skipped"] = 1 }
            };
        }

        Note? victim = null;
        if (conflicting != null && policy == ImportConflictPolicy.Replace)
        {
            // Reload the current stored content before copying it. The listed note may have
            // changed or been deleted.
            victim = await _noteService.GetNoteAsync(conflicting.NoteId).ConfigureAwait(false);
            if (victim is null)
                conflicting = null;
            else if (!await CaptureReplacedNoteAsync(victim, cancellationToken).ConfigureAwait(false))
                return CouldNotCapture();
        }

        var missingImages = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var blocks = await ReadBlocksAsync(markdown, request.Options, missingImages, cancellationToken).ConfigureAwait(false);

        Note note;
        if (victim != null)
        {
            // Content stays empty because a raw copy would bring the file back if the blocks were emptied.
            victim.Content = string.Empty;
            victim.Blocks = blocks;
            note = victim;
        }
        else
        {
            if (conflicting != null)
            {
                var usedTitles = new HashSet<string>(candidates.Select(n => n.Title), StringComparer.OrdinalIgnoreCase);
                title = ImportNaming.NextAvailableName(title, usedTitles);
            }

            note = new Note
            {
                NoteId = Guid.NewGuid().ToString(),
                Title = title,
                FolderId = targetFolderId,
                Content = string.Empty,
                Blocks = blocks
            };
        }

        var save = await _noteService.SaveNoteAsync(note).ConfigureAwait(false);
        var result = new ImportExportResult
        {
            Success = save.IsSuccess,
            ContentType = ContentType,
            FormatId = FormatId,
            ProcessedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = save.IsSuccess ? 1 : 0 },
            ErrorMessage = save.IsSuccess ? null : save.ErrorMessage
        };
        if (save.IsSuccess && missingImages.Count > 0)
            result.Warnings.Add(TransferWarning.Plural("MarkdownImagesMissing", missingImages.Count));
        return result;
    }

    private Task<List<Block>> ReadBlocksAsync(
        string markdown,
        IReadOnlyDictionary<string, object?> options,
        HashSet<string> missing,
        CancellationToken cancellationToken)
    {
        var folder = ImportExportOptionKeys.GetStringOption(options, ImportExportOptionKeys.SourceFolder);
        var index = options.TryGetValue(ImportExportOptionKeys.VaultImages, out var value) ? value as VaultImageIndex : null;

        return NoteBlockMarkdownConverter.DeserializeWithEmbedsAsync(
            markdown,
            async embed =>
            {
                if (folder is not null && index?.Find(folder, embed.Target) is { } file)
                {
                    if (index.Stored.TryGetValue(file, out var known))
                        return known;

                    var stored = await _images.ImportAndCopyAsync(file, cancellationToken).ConfigureAwait(false);
                    cancellationToken.ThrowIfCancellationRequested();
                    if (stored.IsSuccess && stored.Value is not null)
                        return index.Stored[file] = Path.GetFileName(stored.Value);
                }
                else if (IsAlreadyStored(embed.Target))
                {
                    // An export from this app names its own stored images so the line is read as written.
                    return string.Empty;
                }

                missing.Add(embed.Target);
                return null;
            },
            flattenWikiLinks: folder is not null);
    }

    private static bool IsAlreadyStored(string target) =>
        MnemoAppPaths.IsStoredAbsolutePath(target)
            ? MnemoAppPaths.ResolveStoredImagePath(target) is not null
            : SharedImageStore.IsContentName(target)
                ? File.Exists(Path.Combine(MnemoAppPaths.GetImageAssetsDirectory(), target))
                : target == Path.GetFileName(target) && MnemoAppPaths.ResolveStoredImagePath(target) is not null;

    public async Task<ImportExportResult> ExportAsync(ImportExportRequest request, CancellationToken cancellationToken = default)
    {
        if (request.Payload is not Note note)
        {
            return new ImportExportResult
            {
                Success = false,
                ContentType = ContentType,
                FormatId = FormatId,
                ErrorMessage = "Markdown export requires a Note payload."
            };
        }

        var names = DatabaseTables.DefaultNames(_localization);
        var tables = _databases is not null && note.Blocks is { Count: > 0 }
            ? await DatabaseTables.ForBlocksAsync(_databases, note.Blocks, names, cancellationToken).ConfigureAwait(false)
            : null;
        var markdown = note.Blocks is { Count: > 0 }
            ? NoteBlockMarkdownConverter.Serialize(DatabaseBlocks.Expand(note.Blocks, tables))
            : note.Content ?? string.Empty;
        if (await FrontMatterAsync(note.NoteId, names, cancellationToken).ConfigureAwait(false) is { } frontMatter)
            markdown = frontMatter + markdown;
        await File.WriteAllTextAsync(request.FilePath, markdown, Encoding.UTF8, cancellationToken).ConfigureAwait(false);

        return new ImportExportResult
        {
            Success = true,
            ContentType = ContentType,
            FormatId = FormatId,
            ProcessedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = 1 }
        };
    }

    /// <summary>The properties of a database row, or null for a note that is not a row.</summary>
    private async Task<string?> FrontMatterAsync(string noteId, Func<DatabaseProperty, string> names, CancellationToken cancellationToken)
    {
        if (_databases is null || await _databases.GetRowAsync(noteId, cancellationToken).ConfigureAwait(false) is not { } row)
            return null;
        if (await _databases.GetAsync(row.DatabaseId, cancellationToken).ConfigureAwait(false) is not { } record)
            return null;
        return DatabaseFrontMatter.Write(record, row, names);
    }

    /// <summary>The original id must stay live for existing references so the copy is the one held in the trash.</summary>
    private async Task<bool> CaptureReplacedNoteAsync(Note victim, CancellationToken cancellationToken)
    {
        var copy = new Note
        {
            NoteId = Guid.NewGuid().ToString(),
            // Leave Sid unset so the copy receives a unique id without changing existing
            // references.
            Title = victim.Title,
            FolderId = victim.FolderId,
            FolderPath = victim.FolderPath,
            ParentNoteId = victim.ParentNoteId,
            Order = victim.Order,
            Content = victim.Content,
            Blocks = victim.Blocks is null ? null : new List<Block>(victim.Blocks),
            IsFavorite = victim.IsFavorite,
            Emoji = victim.Emoji,
            Cover = victim.Cover,
            CoverCrop = victim.CoverCrop,
            Tags = [.. victim.Tags],
            CreatedAt = victim.CreatedAt
        };

        var saved = await _noteService.SaveNoteAsync(copy).ConfigureAwait(false);
        if (!saved.IsSuccess)
            return false;

        var entries = 0;
        try
        {
            var action = await _trash
                .DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, copy.NoteId)], cancellationToken)
                .ConfigureAwait(false);
            entries = action.Entries.Count;
        }
        finally
        {
            // Remove an uncaptured live copy after either refusal or failure. Deletion may still
            // fail or be refused if another operation holds the copy.
            if (entries == 0)
                await _noteService.DeleteNoteAsync(copy.NoteId).ConfigureAwait(false);
        }

        return entries > 0;
    }

    private ImportExportResult CouldNotCapture() => new()
    {
        Success = false,
        ContentType = ContentType,
        FormatId = FormatId,
        ProcessedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = 0 },
        ErrorMessage = "The note that is here could not be put in the trash, so it was left as it is."
    };
}
