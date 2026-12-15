using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services.Search;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Search;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Search;

public sealed class NotesSearchProviderTests
{
    [Fact]
    public async Task FindsANoteByAWordInItsBodyAndSnipsAroundIt()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var filler = string.Concat(Enumerable.Repeat("lorem ipsum dolor sit amet ", 12));
        await SaveAsync(h, "Geology", $"{filler}granite is igneous {filler}");

        var item = Assert.Single(await SearchAsync(h, index, "granite"));

        Assert.Equal("Geology", item.Title);
        Assert.Contains("granite", item.Preview);
        Assert.StartsWith("...", item.Preview);
        Assert.EndsWith("...", item.Preview);
        Assert.InRange(item.Preview!.Length, 100, 130);
    }

    [Fact]
    public async Task FindsANoteByItsTitleAlone()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        await SaveAsync(h, "Volcanoes", "magma");

        Assert.Equal("Volcanoes", Assert.Single(await SearchAsync(h, index, "volcano")).Title);
    }

    [Fact]
    public async Task MatchAllWantsEveryWordSomewhereInTheNote()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        await SaveAsync(h, "Rocks", "granite basalt");
        await SaveAsync(h, "Weather", "granite rain");

        var any = await SearchAsync(h, index, "granite basalt");
        var all = await SearchAsync(h, index, "granite basalt", matchAll: true);

        Assert.Equal(2, any.Count);
        Assert.Equal("Rocks", Assert.Single(all).Title);
    }

    [Fact]
    public async Task FuzzyOffWantsTheLettersAsTyped()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        await SaveAsync(h, "Rocks", "granite");

        Assert.Single(await SearchAsync(h, index, "granit", fuzzy: false));
        Assert.Empty(await SearchAsync(h, index, "granyte", fuzzy: false));
        Assert.Single(await SearchAsync(h, index, "granyte", fuzzy: true));
    }

    [Fact]
    public async Task AHitCarriesItsFolderAndEditTime()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = await SaveAsync(h, "Rocks", "granite");

        var item = Assert.Single(await SearchAsync(h, index, "granite"));

        Assert.Equal(note.ModifiedAt, item.ModifiedAt);
        Assert.Equal(note.FolderId, item.FolderId);
    }

    [Fact]
    public async Task ACancelledSearchThrows()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        await SaveAsync(h, "Rocks", "granite");
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => SearchAsync(h, index, "granite", token: cts.Token));
    }

    [Fact]
    public async Task ACancelledSearchDoesNotThrowAwayTheBuild()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var gate = new TaskCompletionSource();
        var source = new CountingSource(h.Store) { Block = gate.Task };
        using var index = new NoteTextIndex(source, h.Store);
        await SaveAsync(h, "Rocks", "granite");
        using var cts = new CancellationTokenSource();

        var cancelled = SearchAsync(h, index, "granite", token: cts.Token);
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cancelled);
        gate.SetResult();

        Assert.Single(await SearchAsync(h, index, "granite"));
        Assert.Equal(1, source.NoteReads);
    }

    [Fact]
    public async Task ACancelledLoadIsRetriedByTheNextSearch()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var source = new CountingSource(h.Store) { FailNextRead = true };
        using var index = new NoteTextIndex(source, h.Store);
        await SaveAsync(h, "Rocks", "granite");

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => SearchAsync(h, index, "granite"));

        Assert.Single(await SearchAsync(h, index, "granite"));
    }

    private static async Task<Note> SaveAsync(NoteSidMigrationHarness h, string title, string body)
    {
        var note = new Note
        {
            Title = title,
            Blocks = [new Block { Type = BlockType.Text, Sid = "aaaaa", Spans = [InlineSpan.Plain(body)] }],
        };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<IReadOnlyList<SearchResultItem>> SearchAsync(
        NoteSidMigrationHarness h,
        NoteTextIndex index,
        string text,
        bool matchAll = false,
        bool fuzzy = true,
        CancellationToken token = default)
    {
        var provider = new NotesSearchProvider(index, new LibraryFolderService(h.LibraryStore));
        return await provider.SearchAsync(SearchQuery.Create(text, matchAllTokens: matchAll, fuzzy: fuzzy), token);
    }

    internal sealed class CountingSource(NoteCommitStore inner) : INoteSearchSource
    {
        public int NoteReads { get; private set; }
        public bool FailNextRead { get; set; }
        public int FailOnCall { get; set; }
        public List<int> Batches { get; } = [];

        public Task? Block { get; set; }
        public Func<Task>? DuringRead { get; set; }

        public event Action<string>? NotesChanged
        {
            add => inner.NotesChanged += value;
            remove => inner.NotesChanged -= value;
        }

        public Task<IReadOnlyList<string>> ReadNoteIdsAsync(CancellationToken cancellationToken = default) =>
            inner.ReadNoteIdsAsync(cancellationToken);

        public async Task<IReadOnlyDictionary<string, Note>> ReadNotesAsync(IReadOnlyList<string> noteIds, CancellationToken cancellationToken = default)
        {
            NoteReads++;
            Batches.Add(noteIds.Count);
            if (FailNextRead || NoteReads == FailOnCall)
            {
                FailNextRead = false;
                throw new OperationCanceledException();
            }

            if (Block is not null)
                await Block;

            var read = await inner.ReadNotesAsync(noteIds, cancellationToken);
            if (DuringRead is { } during)
            {
                DuringRead = null;
                await during();
            }

            return read;
        }
    }
}
