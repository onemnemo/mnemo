using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class NoteSharedWriteTests
{
    private static List<Note> Batch(int count, string prefix = "n") =>
        Enumerable.Range(0, count).Select(i => NewNote($"{prefix}{i}", $"Title {i}")).ToList();

    [Fact]
    public async Task Creating_notes_stores_each_with_version_one_a_distinct_sid_and_one_index_entry()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("existing", "Existing"));
        var notes = Batch(300);
        var progress = new List<int>();

        var result = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync(notes, new SynchronousProgress(progress.Add)));

        Assert.True(result.IsSuccess);
        var stored = await kit.StoredNotesAsync();
        Assert.Equal(301, stored.Count);
        Assert.All(notes, n => Assert.Equal(1, stored[n.NoteId].Ver));
        Assert.Equal(301, stored.Values.Select(n => n.Sid).Distinct().Count());
        Assert.All(stored.Values, n => Assert.True(Sid.IsWellFormedNoteSid(n.Sid)));
        var index = await kit.IndexAsync();
        Assert.Equal(301, index.Count);
        Assert.Equal(index.Count, index.Distinct().Count());
        Assert.Equal(300, progress.Count);
    }

    [Fact]
    public async Task Creating_notes_keeps_a_creation_time_the_caller_set_and_stamps_the_rest()
    {
        await using var kit = new NoteStoreKit();
        var dated = NewNote("dated");
        dated.CreatedAt = new DateTime(2020, 5, 6, 7, 8, 9, DateTimeKind.Utc);
        var plain = NewNote("plain");
        plain.CreatedAt = default;
        var before = DateTime.UtcNow;

        await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([dated, plain]));

        var stored = await kit.StoredNotesAsync();
        Assert.Equal(new DateTime(2020, 5, 6, 7, 8, 9, DateTimeKind.Utc), stored["dated"].CreatedAt.ToUniversalTime());
        Assert.True(stored["plain"].CreatedAt.ToUniversalTime() >= before.AddSeconds(-1));
        Assert.True(stored["dated"].ModifiedAt.ToUniversalTime() >= before.AddSeconds(-1));
    }

    [Fact]
    public async Task Creating_notes_repairs_block_sids_like_a_save()
    {
        await using var kit = new NoteStoreKit();
        var note = NewNote("with-blocks");
        note.Blocks = [new Block { Sid = "dup" }, new Block { Sid = "dup" }, new Block { Sid = string.Empty }];

        await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([note]));

        var blocks = (await kit.StoredNotesAsync())["with-blocks"].Blocks!;
        Assert.Equal(3, blocks.Select(b => b.Sid).Distinct().Count());
        Assert.All(blocks, b => Assert.True(Sid.IsWellFormedBlockSid(b.Sid)));
    }

    [Fact]
    public async Task A_sid_is_minted_apart_from_the_stored_corpus_and_the_rest_of_the_batch()
    {
        var candidates = new Queue<string>(["aaaaaa", "aaaaaa", "bbbbbb", "bbbbbb", "cccccc", "dddddd"]);
        var sids = new SidGenerator(length => candidates.Count > 0 ? candidates.Dequeue() : new string('x', length));
        await using var kit = new NoteStoreKit(sids);
        var store = kit.Notes;
        var first = NewNote("first");
        first.Sid = "aaaaaa";
        await store.PutAsync(first);
        var second = NewNote("second");
        var third = NewNote("third");

        await store.WriteSharedAsync(write => write.CreateNotesAsync([second, third]));

        Assert.Equal("aaaaaa", first.Sid);
        Assert.Equal("bbbbbb", second.Sid);
        Assert.Equal("cccccc", third.Sid);
    }

    [Fact]
    public async Task After_the_commit_one_hint_per_note_and_one_library_change_are_raised()
    {
        await using var kit = new NoteStoreKit();
        var notes = Batch(25);

        await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync(notes));

        Assert.Equal(25, kit.Hints.Seen.Count(h => h.Kind == NoteSyncAdapter.KindName));
        Assert.Equal(notes.Select(n => n.NoteId).Order(), kit.Hints.Seen.Where(h => h.Kind == NoteSyncAdapter.KindName).Select(h => h.Id!).Order());
        var change = Assert.Single(kit.Changes);
        Assert.Equal(NoteChangeKind.Library, change.Kind);
        Assert.Null(change.NoteId);
        Assert.Empty(kit.NotesChangedIds);
    }

    [Fact]
    public async Task A_throw_inside_the_callback_rolls_everything_back_and_announces_nothing()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("kept"));
        var changesBefore = kit.Changes.Count;
        var hintsBefore = kit.Hints.Seen.Count;

        await Assert.ThrowsAsync<InvalidOperationException>(() => kit.Notes.WriteSharedAsync<bool>(async write =>
        {
            Assert.True((await write.CreateNotesAsync(Batch(40))).IsSuccess);
            throw new InvalidOperationException("boom after the notes were written");
        }));

        Assert.Single(await kit.StoredNotesAsync());
        Assert.Equal(["kept"], await kit.IndexAsync());
        Assert.Equal(changesBefore, kit.Changes.Count);
        Assert.Equal(hintsBefore, kit.Hints.Seen.Count);
    }

    [Fact]
    public async Task A_cancel_part_way_rolls_everything_back_and_announces_nothing()
    {
        await using var kit = new NoteStoreKit();
        using var cts = new CancellationTokenSource();
        var notes = Batch(500);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync(notes, new SynchronousProgress(done =>
            {
                if (done == 10)
                    cts.Cancel();
            })), cts.Token));

        Assert.Empty(await kit.StoredNotesAsync());
        Assert.Empty(await kit.IndexAsync());
        Assert.Empty(kit.Changes);
        Assert.Empty(kit.Hints.Seen);
    }

    [Fact]
    public async Task A_note_id_that_already_exists_refuses_the_whole_batch()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("taken"));
        var changesBefore = kit.Changes.Count;

        var result = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote("fresh"), NewNote("taken")]));

        Assert.False(result.IsSuccess);
        Assert.Equal(["taken"], (await kit.StoredNotesAsync()).Keys.ToList());
        Assert.Equal(["taken"], await kit.IndexAsync());
        Assert.Equal(changesBefore, kit.Changes.Count);
    }

    [Fact]
    public async Task A_note_id_held_by_the_trash_refuses_the_whole_batch()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("trashed"));
        await kit.Notes.CaptureNoteAsync("trashed", "entry-1");

        var result = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote("fresh"), NewNote("trashed")]));

        Assert.False(result.IsSuccess);
        Assert.DoesNotContain("fresh", (await kit.StoredNotesAsync()).Keys);
        Assert.Equal(["trashed"], await kit.IndexAsync());
    }

    [Fact]
    public async Task A_blank_or_repeated_id_in_the_batch_refuses_it()
    {
        await using var kit = new NoteStoreKit();

        var repeated = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote("same"), NewNote("same")]));
        var blank = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([NewNote(" ")]));

        Assert.False(repeated.IsSuccess);
        Assert.False(blank.IsSuccess);
        Assert.Empty(await kit.StoredNotesAsync());
    }

    [Fact]
    public async Task An_empty_batch_succeeds_and_writes_nothing()
    {
        await using var kit = new NoteStoreKit();

        var result = await kit.Notes.WriteSharedAsync(write => write.CreateNotesAsync([]));

        Assert.True(result.IsSuccess);
        Assert.Empty(kit.Changes);
    }

    [Fact]
    public async Task A_read_connection_sees_only_committed_data()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("one"));

        var count = await kit.Notes.ReadSharedAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM Storage WHERE Key = 'note_one'";
            return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        });

        Assert.Equal(1, count);
    }

    private sealed class SynchronousProgress(Action<int> report) : IProgress<int>
    {
        public void Report(int value) => report(value);
    }
}
