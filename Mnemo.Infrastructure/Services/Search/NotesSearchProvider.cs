using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Search;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services.Search;

public sealed class NotesSearchProvider : ISearchProvider
{
    private const int SnippetLength = 120;
    private const int SnippetLeadIn = 40;
    private const int PreviewedHits = 10;

    private readonly INoteTextIndex _index;
    private readonly ILibraryFolderService _folders;

    private readonly IDatabaseStore? _databases;
    private readonly ILoggerService? _logger;

    public NotesSearchProvider(INoteTextIndex index, ILibraryFolderService folders, IDatabaseStore? databases = null, ILoggerService? logger = null)
    {
        _index = index;
        _folders = folders;
        _databases = databases;
        _logger = logger;
    }

    public string ProviderId => "notes";
    public string GroupKey => "notes";
    public string GroupDisplayName => "Notes";
    public int GroupOrder => 3;

    public async Task<IReadOnlyList<SearchResultItem>> SearchAsync(SearchQuery query, CancellationToken cancellationToken)
    {
        // Removed before anything is counted so rows nobody can open do not take the place of notes.
        var notes = await _index.GetAsync(cancellationToken).ConfigureAwait(false);
        var hidden = await ReadHiddenAsync(cancellationToken).ConfigureAwait(false);
        if (hidden.Count > 0)
            notes = [.. notes.Where(note => !hidden.Contains(note.NoteId))];
        var folders = (await _folders.ListAsync(cancellationToken).ConfigureAwait(false)).ToDictionary(f => f.Id, StringComparer.Ordinal);
        var paths = new ConcurrentDictionary<string, string>(StringComparer.Ordinal);
        var scores = new double[notes.Count];
        var matched = new bool[notes.Count];

        string PathOf(NoteText note) => note.FolderId is { } folderId
            ? paths.GetOrAdd(folderId, id => LibraryTree.BuildPath(folders, id))
            : string.Empty;

        var options = new ParallelOptions
        {
            CancellationToken = cancellationToken,
            MaxDegreeOfParallelism = Math.Max(1, Environment.ProcessorCount - 1)
        };
        Parallel.For(0, notes.Count, options, i =>
        {
            var note = notes[i];
            if (!TextSearchMatch.MatchTokens(note.Title, note.Body, query.Tokens, query.MatchAllTokens, query.Fuzzy))
                return;

            matched[i] = true;
            scores[i] = SimpleSearchScorer.Compute(note.Title, PathOf(note), note.Body, query.Tokens, query.Fuzzy, query.MatchAllTokens);
        });

        // Only shown hits pay for a snippet.
        var previewed = new HashSet<int>(
            Enumerable.Range(0, notes.Count)
                .Where(i => matched[i])
                .OrderByDescending(i => scores[i])
                .ThenBy(i => notes[i].Title, StringComparer.OrdinalIgnoreCase)
                .Take(Math.Max(query.GetLimitForGroup(GroupKey), PreviewedHits)));

        var results = new List<SearchResultItem>();
        for (var i = 0; i < notes.Count; i++)
        {
            if (!matched[i])
                continue;

            var note = notes[i];
            var folderPath = PathOf(note);
            results.Add(new SearchResultItem
            {
                Id = note.NoteId,
                Type = SearchResultType.Note,
                ProviderId = ProviderId,
                Title = note.Title,
                Subtitle = string.IsNullOrWhiteSpace(folderPath) ? null : folderPath,
                Preview = previewed.Contains(i) ? BuildSnippet(note.Body, query.Tokens, query.Fuzzy) : null,
                GroupName = string.IsNullOrWhiteSpace(folderPath) ? GroupDisplayName : folderPath,
                GroupId = note.FolderId,
                FolderId = note.FolderId,
                ModifiedAt = note.ModifiedAt,
                Score = scores[i],
                NavigationTarget = new SearchNavigationTarget
                {
                    Route = "notes",
                    Parameter = note.NoteId,
                    Href = "notes"
                },
                Href = "notes",
                Payload = note.NoteId
            });
        }

        return results;
    }

    /// <summary>
    /// The rows of databases that are not shown. Empty when they cannot be read so search still works when the
    /// database store fails.
    /// </summary>
    private async Task<IReadOnlySet<string>> ReadHiddenAsync(CancellationToken cancellationToken)
    {
        if (_databases is null)
            return ImmutableHashSet<string>.Empty;

        try
        {
            return await _databases.ListHiddenRowIdsAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger?.Log(LogLevel.Warning, "Search", "The rows of hidden databases could not be read for a search.", ex);
            return ImmutableHashSet<string>.Empty;
        }
    }

    private static string? BuildSnippet(string content, IReadOnlyList<string> tokens, bool fuzzy)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            return null;
        }

        var start = 0;
        if (TextSearchMatch.TryFindFirstMatch(content, tokens, fuzzy, out var index, out _))
        {
            start = Math.Max(0, index - SnippetLeadIn);
        }

        var length = Math.Min(SnippetLength, content.Length - start);
        var snippet = Flatten(content.AsSpan(start, length));
        if (start > 0)
        {
            snippet = "..." + snippet;
        }

        return start + length < content.Length ? snippet + "..." : snippet;
    }

    private static string Flatten(ReadOnlySpan<char> text)
    {
        var builder = new StringBuilder(text.Length);
        var gap = false;
        foreach (var c in text)
        {
            if (char.IsWhiteSpace(c))
            {
                gap = builder.Length > 0;
                continue;
            }

            if (gap)
            {
                builder.Append(' ');
                gap = false;
            }

            builder.Append(c);
        }

        return builder.ToString();
    }
}
