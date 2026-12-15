using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Search;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Search;

public sealed class NoteTextIndexTests
{
    [Fact]
    public async Task TheFirstCallReadsEveryLiveNoteOnce()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var source = new NotesSearchProviderTests.CountingSource(h.Store);
        using var index = new NoteTextIndex(source, h.Store);
        await SaveAsync(h, "One", "alpha");
        await SaveAsync(h, "Two", "beta");

        var first = await index.GetAsync(CancellationToken.None);
        await index.GetAsync(CancellationToken.None);

        Assert.Equal(2, first.Count);
        Assert.Equal(1, source.NoteReads);
    }

    [Fact]
    public async Task AFailedBuildOwesOnlyWhatWasNotLoaded()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var source = new NotesSearchProviderTests.CountingSource(h.Store) { FailOnCall = 2 };
        using var index = new NoteTextIndex(source, h.Store);
        for (var i = 0; i < 300; i++)
            await SaveAsync(h, "Note " + i, "alpha");

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => index.GetAsync(CancellationToken.None));
        var result = await index.GetAsync(CancellationToken.None);

        Assert.Equal(300, result.Count);
        Assert.Equal([256, 44, 44], source.Batches);
    }

    [Fact]
    public async Task ANoteWriteRefreshesThatNoteOnly()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var source = new NotesSearchProviderTests.CountingSource(h.Store);
        using var index = new NoteTextIndex(source, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        await SaveAsync(h, "Two", "beta");
        await index.GetAsync(CancellationToken.None);

        await h.Store.CommitAsync(note.NoteId, Body("gamma"), note.Ver, "req-1");
        var after = await index.GetAsync(CancellationToken.None);

        Assert.Equal(2, source.NoteReads);
        Assert.Equal("gamma", after.Single(n => n.NoteId == note.NoteId).Body);
        Assert.Equal("beta", after.Single(n => n.Title == "Two").Body);
    }

    [Fact]
    public async Task ARenameAndAFolderMoveAreSeen()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        await index.GetAsync(CancellationToken.None);

        await h.Store.UpdateMetadataAsync(note.NoteId, NoteMetadata.FromNote(note) with { Title = "Renamed", FolderId = "f1" });
        var after = Assert.Single(await index.GetAsync(CancellationToken.None));

        Assert.Equal("Renamed", after.Title);
        Assert.Equal("f1", after.FolderId);
    }

    [Fact]
    public async Task ANewNoteAppearsAndADeletedOneGoes()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var one = await SaveAsync(h, "One", "alpha");
        await index.GetAsync(CancellationToken.None);

        var two = await SaveAsync(h, "Two", "beta");
        Assert.Equal(2, (await index.GetAsync(CancellationToken.None)).Count);

        await h.Notes.DeleteNoteAsync(one.NoteId);
        Assert.Equal(two.NoteId, Assert.Single(await index.GetAsync(CancellationToken.None)).NoteId);
    }

    [Fact]
    public async Task ATrashedNoteLeavesAndComesBack()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        Assert.Single(await index.GetAsync(CancellationToken.None));

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        Assert.Empty(await index.GetAsync(CancellationToken.None));

        await h.Store.RestoreNoteAsync("e1");
        Assert.Equal("alpha", Assert.Single(await index.GetAsync(CancellationToken.None)).Body);
    }

    [Fact]
    public async Task ARootedRestoreIsSeenWithoutASearchWhileTheNoteWasHeld()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var folder = new NoteFolder { Name = "Geology" };
        Assert.True((await h.Folders.SaveFolderAsync(folder)).IsSuccess);
        var note = new Note { Title = "One", FolderId = folder.FolderId, Blocks = Body("alpha") };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        Assert.Equal(folder.FolderId, Assert.Single(await index.GetAsync(CancellationToken.None)).FolderId);

        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        await h.Folders.DeleteFolderAsync(folder.FolderId);
        await h.Store.RestoreNoteAsync("e1");

        Assert.Null(Assert.Single(await index.GetAsync(CancellationToken.None)).FolderId);
    }

    [Fact]
    public async Task AFolderTrashedAndRestoredThroughTheLibraryPathComesBack()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var folder = new NoteFolder { Name = "Geology" };
        Assert.True((await h.Folders.SaveFolderAsync(folder)).IsSuccess);
        var note = new Note { Title = "One", FolderId = folder.FolderId, Blocks = Body("alpha") };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        Assert.Single(await index.GetAsync(CancellationToken.None));

        await h.FolderTrash.CaptureAsync(folder.FolderId, "e1");
        Assert.Empty(await index.GetAsync(CancellationToken.None));

        await h.FolderTrash.RestoreAsync("e1");
        Assert.Equal("alpha", Assert.Single(await index.GetAsync(CancellationToken.None)).Body);
    }

    [Fact]
    public async Task ATagEditIsSeen()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        var before = Assert.Single(await index.GetAsync(CancellationToken.None)).ModifiedAt;

        await h.Store.EditTagsAsync(note.NoteId, ["rocks"], []);

        var after = Assert.Single(await index.GetAsync(CancellationToken.None)).ModifiedAt;
        Assert.True(after > before);
    }

    [Fact]
    public async Task AWriteLandingDuringARefreshIsNotLost()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var source = new NotesSearchProviderTests.CountingSource(h.Store);
        using var index = new NoteTextIndex(source, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        source.DuringRead = () => h.Store.CommitAsync(note.NoteId, Body("gamma"), note.Ver, "req-1");

        var result = await index.GetAsync(CancellationToken.None);

        Assert.Equal("gamma", Assert.Single(result).Body);
    }

    [Fact]
    public async Task APurgedNoteLeaves()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = await SaveAsync(h, "One", "alpha");
        await h.Store.CaptureNoteAsync(note.NoteId, "e1");
        Assert.Empty(await index.GetAsync(CancellationToken.None));

        await h.Store.PurgeNoteAsync("e1");

        Assert.Empty(await index.GetAsync(CancellationToken.None));
    }

    [Fact]
    public async Task NestedBlockTextIsIndexed()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        using var index = new NoteTextIndex(h.Store, h.Store);
        var note = new Note
        {
            Title = "Nested",
            Blocks =
            [
                new Block
                {
                    Type = BlockType.Text,
                    Sid = "aaaaa",
                    Spans = [InlineSpan.Plain("outer")],
                    Children = [new Block { Type = BlockType.Text, Sid = "bbbbb", Spans = [InlineSpan.Plain("inner")] }],
                },
            ],
        };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);

        Assert.Equal("outer\ninner", Assert.Single(await index.GetAsync(CancellationToken.None)).Body);
    }

    private static List<Block> Body(string text) =>
        [new Block { Type = BlockType.Text, Sid = "aaaaa", Spans = [InlineSpan.Plain(text)] }];

    private static async Task<Note> SaveAsync(NoteSidMigrationHarness h, string title, string body)
    {
        var note = new Note { Title = title, Blocks = Body(body) };
        Assert.True((await h.Notes.SaveNoteAsync(note)).IsSuccess);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }
}
