using System.Text.Json;

using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Assets;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Host.Notes;

// Fails closed so the sweep never deletes against a partly read corpus.
public sealed class NoteAssetReferenceSource : IAssetReferenceSource
{
    private const string AttachmentPrefix = "attachment:";

    // Marks a cover that names an uploaded image rather than a preset.
    private const string CoverAssetPrefix = "asset:";

    private readonly IStorageProvider _storage;
    private readonly INoteCommitStore _notes;
    private readonly INoteSidMigrator _migrator;

    public NoteAssetReferenceSource(IStorageProvider storage, INoteCommitStore notes, INoteSidMigrator migrator)
    {
        _storage = storage;
        _notes = notes;
        _migrator = migrator;
    }

    public bool IsReady => _migrator.IsComplete;

    public async Task<IReadOnlyCollection<string>> CollectReferencedIdsAsync(CancellationToken cancellationToken = default)
    {
        // No index means no note was saved so the corpus is empty.
        var index = await _storage.LoadAsync<List<string>>(NoteCommitStore.IndexKey).ConfigureAwait(false);
        if (!index.IsSuccess && index.Exception is not null)
            throw new InvalidOperationException("The note index could not be read; refusing to sweep against an unknown corpus.", index.Exception);

        var referenced = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var noteId in (index.IsSuccess ? index.Value : null) ?? [])
        {
            cancellationToken.ThrowIfCancellationRequested();
            var note = await _notes.LoadAsync(noteId, cancellationToken).ConfigureAwait(false);
            if (!note.IsSuccess && note.Exception is not null)
                throw new InvalidOperationException($"Note '{noteId}' could not be read; refusing to sweep against a partly read corpus.", note.Exception);
            // A delete between the two reads can leave an indexed note missing.
            if (!note.IsSuccess || note.Value is null)
                throw new InvalidOperationException($"Note '{noteId}' is indexed but missing; refusing to sweep until the corpus reads consistently.");

            CollectFromNote(note.Value, referenced);
        }
        return referenced;
    }

    private static void CollectFromNote(Note note, HashSet<string> into)
    {
        CollectFromBlocks(note.Blocks, into);
        if (ParseReference(CoverAssetId(note.Cover)) is { } cover)
            into.Add(cover);
    }

    // The prefix comes off here because ParseReference rejects anything with a colon.
    private static string? CoverAssetId(string? cover) =>
        cover is not null && cover.StartsWith(CoverAssetPrefix, StringComparison.OrdinalIgnoreCase)
            ? cover[CoverAssetPrefix.Length..]
            : null;

    private static void CollectFromBlocks(IReadOnlyList<Block>? blocks, HashSet<string> into)
    {
        if (blocks is null)
            return;

        foreach (var block in blocks)
        {
            if (block.Payload is ImagePayload image && ParseReference(image.Path) is { } id)
                into.Add(id);
            CollectFromUnreadablePayload(block.UnknownPayloadJson, into);
            CollectFromBlocks(block.Children, into);
        }
    }

    // Over-collecting costs nothing while missing one would delete an image this build cannot see.
    private static void CollectFromUnreadablePayload(string? json, HashSet<string> into)
    {
        if (string.IsNullOrWhiteSpace(json))
            return;

        try
        {
            using var document = JsonDocument.Parse(json);
            CollectStrings(document.RootElement, into);
        }
        catch (JsonException)
        {
            // Nothing to walk here since the block's own bytes are written back untouched.
        }
    }

    private static void CollectStrings(JsonElement element, HashSet<string> into)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.String:
                if (ParseReference(element.GetString()) is { } id)
                    into.Add(id);
                break;
            case JsonValueKind.Object:
                foreach (var property in element.EnumerateObject())
                    CollectStrings(property.Value, into);
                break;
            case JsonValueKind.Array:
                foreach (var item in element.EnumerateArray())
                    CollectStrings(item, into);
                break;
        }
    }

    private static string? ParseReference(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return null;

        if (path.StartsWith(AttachmentPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var rest = path[AttachmentPrefix.Length..];
            var end = rest.IndexOf(':');
            var guid = end >= 0 ? rest[..end] : rest;
            return string.IsNullOrWhiteSpace(guid) ? null : guid;
        }

        if (MnemoAppPaths.IsStoredAbsolutePath(path))
        {
            // Desktop-era references resolve by file name so a named file is never swept.
            var name = MnemoAppPaths.StoredFileName(path);
            return name.Length == 0 ? null : name;
        }

        // URLs and other schemes are not store files so they are not referenced.
        return path.Contains('/') || path.Contains('\\') || path.Contains(':') ? null : path;
    }
}
