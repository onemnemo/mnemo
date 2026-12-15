using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>Database writes that change a note stored as block rows keep its blocks.</summary>
public sealed class DatabaseBlockRowsTests
{
    private static Block TextBlock(string text) => new() { Type = BlockType.Text, Spans = [InlineSpan.Plain(text)] };

    private static async Task SaveBodyAsync(NoteStoreKit kit, string noteId, params Block[] blocks)
    {
        var note = (await kit.Notes.LoadAsync(noteId)).Value!;
        Assert.Equal(NoteCommitOutcome.Applied, (await kit.Notes.CommitAsync(noteId, blocks, note.Ver, Guid.NewGuid().ToString())).Outcome);
        Assert.Equal(1L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = $id", ("$id", noteId)));
    }

    [Fact]
    public async Task A_batch_rename_of_a_row_saved_as_block_rows_keeps_its_body()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        var host = NewNote("host", "Host");
        host.Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload("db-1"), Spans = [InlineSpan.Plain(string.Empty)] }];
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), host, NewRows(1))).IsSuccess);
        await SaveBodyAsync(kit, "row-0", TextBlock("row body"), TextBlock("second"));

        var result = await kit.Databases.ApplyBatchAsync("db-1", new DatabaseBatch([new BatchWrite("row-0", Title: "Named")]));

        Assert.True(result.IsSuccess, result.ErrorMessage);
        var row = (await kit.Notes.LoadAsync("row-0")).Value!;
        Assert.Equal("Named", row.Title);
        Assert.Equal(["row body", "second"], row.Blocks!.Select(b => (b.Spans![0] as TextSpan)?.Text));
    }

    [Fact]
    public async Task Placing_a_note_saved_as_block_rows_under_a_parent_keeps_its_body()
    {
        await using var kit = new NoteStoreKit(blockRows: true);
        await kit.Notes.PutAsync(NewNote("parent", "Parent"));
        var child = NewNote("child", "Child");
        child.Blocks = [TextBlock("one"), TextBlock("two")];
        await kit.Notes.PutAsync(child);
        Assert.Equal(1L, await kit.ScalarAsync("SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = 'child'"));

        var placed = await kit.Notes.WriteSharedAsync(write => write.PlaceNotesAsync([("child", "parent", null)]));

        Assert.Equal(["child"], placed);
        var note = (await kit.Notes.LoadAsync("child")).Value!;
        Assert.Equal("parent", note.ParentNoteId);
        Assert.Equal(["one", "two"], note.Blocks!.Select(b => (b.Spans![0] as TextSpan)?.Text));
    }
}
