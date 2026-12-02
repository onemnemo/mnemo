using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>A new host note can only be filed under a parent that exists and is not in the trash.</summary>
public sealed class DatabaseCreateParentTests
{
    private static Mnemo.Core.Models.Note HostUnder(string parentId)
    {
        var host = NewNote("host", "Tasks page");
        host.ParentNoteId = parentId;
        return host;
    }

    private static async Task AssertNothingWrittenAsync(NoteStoreKit kit)
    {
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal("0", await kit.TextAsync("SELECT COUNT(*) FROM DatabaseRows"));
        var stored = await kit.StoredNotesAsync();
        Assert.DoesNotContain("host", stored.Keys);
        Assert.DoesNotContain("row-0", stored.Keys);
    }

    [Fact]
    public async Task A_new_host_note_under_a_missing_parent_is_refused_and_nothing_is_written()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("p"));
        await kit.Databases.InitializeAsync();

        var refused = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostUnder("nowhere"), NewRows(1));

        Assert.False(refused.IsSuccess);
        Assert.Equal(DatabaseFailureKind.ParentUnavailable, refused.Failure!.Kind);
        await AssertNothingWrittenAsync(kit);
    }

    [Fact]
    public async Task A_new_host_note_under_a_parent_held_by_the_trash_is_refused_and_nothing_is_written()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("p"));
        await kit.Databases.InitializeAsync();
        await kit.Notes.CaptureNoteAsync("p", "entry-1");

        var refused = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostUnder("p"), NewRows(1));

        Assert.False(refused.IsSuccess);
        Assert.Equal(DatabaseFailureKind.ParentUnavailable, refused.Failure!.Kind);
        await AssertNothingWrittenAsync(kit);
    }

    [Fact]
    public async Task A_new_host_note_under_a_live_parent_is_created_with_that_parent()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("p"));

        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), HostUnder("p"), NewRows(1));

        Assert.True(created.IsSuccess, created.ErrorMessage);
        var stored = await kit.StoredNotesAsync();
        Assert.Equal("p", stored["host"].ParentNoteId);
        Assert.Equal("host", created.Value!.Database.HostNoteId);
    }
}
