using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap.Trash;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Library;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>A database follows its host note into and out of the trash, including through the host's folder.</summary>
public sealed class DatabaseFolderLivenessTests : IAsyncLifetime
{
    private OldLayoutProfile _profile = null!;
    private LibraryStore _library = null!;
    private LibraryFolderService _folders = null!;
    private TrashService _trash = null!;
    private DatabaseStore _databases = null!;

    public async Task InitializeAsync()
    {
        _profile = await OldLayoutProfile.CreateAsync(oldLayout: false);
        _library = new LibraryStore(_profile.Logger, _profile.Path);
        _folders = new LibraryFolderService(_library);
        _databases = new DatabaseStore(_profile.Notes, _profile.Logger);
        _trash = new TrashService(
            new TrashStore(_profile.TrashDatabase),
            new TrashSourceRegistry([
                new NoteTrashSource(_profile.Notes),
                new FlashcardDeckTrashSource(_profile.Flashcards),
                new FlashcardFactTrashSource(_profile.Flashcards),
                new FlashcardCardTrashSource(_profile.Flashcards),
                new MindmapTrashSource(_profile.Maps),
                new LibraryFolderTrashSource(_library, _profile.Notes),
            ]),
            _profile.Logger);
    }

    public async Task DisposeAsync()
    {
        _trash.Dispose();
        await _library.DisposeAsync();
        await _profile.DisposeAsync();
    }

    private async Task<string> HostInFolderAsync(string folderName)
    {
        var folder = (await _folders.CreateAsync(folderName, null)).Value!.Id;
        var host = new Note
        {
            NoteId = "host",
            Title = "Host",
            FolderId = folder,
            Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }],
        };
        await _profile.Notes.PutAsync(host);
        var created = await _databases.CreateAsync(NoteStoreKit.NewDatabase("host", "db-1"), null, []);
        Assert.True(created.IsSuccess, created.ErrorMessage);
        Assert.True(await _databases.IsLiveAsync("db-1"));
        return folder;
    }

    [Fact]
    public async Task A_database_is_not_live_while_the_hosts_folder_is_in_the_trash_and_is_live_again_when_it_is_restored()
    {
        var folder = await HostInFolderAsync("Work");

        var action = await _trash.DeleteAsync([new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, folder)]);

        Assert.False(await _databases.IsLiveAsync("db-1"));
        Assert.Equal(1, await _profile.CountAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-1';"));

        var restored = Assert.Single(await _trash.RestoreAsync([action.Entries[0].Id]));

        Assert.Equal(TrashRestoreOutcome.Restored, restored.Outcome);
        Assert.True(await _databases.IsLiveAsync("db-1"));
    }

    [Fact]
    public async Task A_database_is_not_live_while_the_host_note_itself_is_in_the_trash_and_is_live_again_when_it_is_restored()
    {
        await HostInFolderAsync("Work");

        var action = await _trash.DeleteAsync([new TrashDeleteRequest(NoteTrashSource.TrashKind, "host")]);

        Assert.False(await _databases.IsLiveAsync("db-1"));

        var restored = Assert.Single(await _trash.RestoreAsync([action.Entries[0].Id]));

        Assert.Equal(TrashRestoreOutcome.Restored, restored.Outcome);
        Assert.True(await _databases.IsLiveAsync("db-1"));
    }
}
