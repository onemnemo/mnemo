using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services.ImportExport.Adapters;

/// <summary>Existing folders are reused because a second import must not build a parallel tree.</summary>
internal sealed class DeckFolderResolver
{
    public const string PathSeparator = "::";

    // Folder names can hold any printable text so a visible separator could merge two chains into one key.
    private const char KeySeparator = '\u001F';

    private readonly IFlashcardLibraryService _library;
    private readonly Dictionary<string, string> _folderIdByChain = new(StringComparer.OrdinalIgnoreCase);
    private int _nextOrder;

    private readonly string? _baseFolderId;

    private DeckFolderResolver(IFlashcardLibraryService library, string? baseFolderId)
    {
        _library = library;
        _baseFolderId = baseFolderId;
    }

    /// <summary>A live base folder roots every path below it. Biology::Cells imported into Biology lands in Biology/Biology/Cells.</summary>
    public static async Task<DeckFolderResolver> CreateAsync(
        IFlashcardLibraryService library,
        CancellationToken cancellationToken,
        string? baseFolderId = null)
    {
        var folders = await library.ListFoldersAsync(cancellationToken).ConfigureAwait(false);
        var byId = folders.ToDictionary(f => f.Id, StringComparer.Ordinal);
        if (baseFolderId is not null && !byId.ContainsKey(baseFolderId))
            baseFolderId = null;

        var resolver = new DeckFolderResolver(library, baseFolderId);
        foreach (var folder in folders)
        {
            resolver._nextOrder = Math.Max(resolver._nextOrder, folder.Order + 1);
            var chain = FoldersOf(folder, byId);
            var start = baseFolderId is null ? 0 : chain.FindIndex(f => f.Id == baseFolderId) + 1;
            if (start == 0 && baseFolderId is not null)
                continue;
            var names = chain.Skip(start).Select(f => LibraryTree.NameKey(f.Name)).ToList();
            if (names.Count > 0)
                resolver._folderIdByChain.TryAdd(string.Join(KeySeparator, names), folder.Id);
        }

        return resolver;
    }

    /// <summary>A path with no segment left after trimming is taken as a plain name.</summary>
    public async Task<(string? FolderId, string DeckName)> ResolvePathAsync(string path, CancellationToken cancellationToken)
    {
        var segments = path
            .Split(PathSeparator, StringSplitOptions.None)
            .Select(segment => segment.Trim())
            .Where(segment => segment.Length > 0)
            .ToArray();

        if (segments.Length == 0)
            return (_baseFolderId, path);

        var folderId = await ResolveAsync(segments[..^1], cancellationToken).ConfigureAwait(false);
        return (folderId, segments[^1]);
    }

    public static string PathOf(IReadOnlyList<string> folderChain, string deckName) =>
        string.Join(PathSeparator, folderChain.Append(deckName));

    private async Task<string?> ResolveAsync(IReadOnlyList<string> chain, CancellationToken cancellationToken)
    {
        var parentId = _baseFolderId;
        for (var i = 0; i < chain.Count; i++)
        {
            var key = string.Join(KeySeparator, chain.Take(i + 1).Select(LibraryTree.NameKey));
            if (!_folderIdByChain.TryGetValue(key, out var folderId))
            {
                folderId = Guid.NewGuid().ToString();
                await _library.SaveFolderAsync(
                    new FlashcardFolder(folderId, chain[i], parentId, _nextOrder++),
                    cancellationToken).ConfigureAwait(false);
                _folderIdByChain[key] = folderId;
            }

            parentId = folderId;
        }

        return parentId;
    }

    public static async Task<Dictionary<string, IReadOnlyList<string>>> ChainsByFolderIdAsync(
        IFlashcardLibraryService library, CancellationToken cancellationToken)
    {
        var folders = await library.ListFoldersAsync(cancellationToken).ConfigureAwait(false);
        var byId = folders.ToDictionary(f => f.Id, StringComparer.Ordinal);
        return folders.ToDictionary(f => f.Id, f => ChainOf(f, byId), StringComparer.Ordinal);
    }

    private static IReadOnlyList<string> ChainOf(FlashcardFolder folder, IReadOnlyDictionary<string, FlashcardFolder> byId) =>
        FoldersOf(folder, byId).Select(f => f.Name).ToList();

    private static List<FlashcardFolder> FoldersOf(FlashcardFolder folder, IReadOnlyDictionary<string, FlashcardFolder> byId)
    {
        var chain = new List<FlashcardFolder>();
        var current = folder;
        // Saved data can hold a parent cycle. The depth cap keeps a bad row from hanging a walk.
        for (var depth = 0; current is not null && depth < 64; depth++)
        {
            chain.Add(current);
            if (string.IsNullOrEmpty(current.ParentId) || !byId.TryGetValue(current.ParentId, out current))
                break;
        }

        chain.Reverse();
        return chain;
    }
}
