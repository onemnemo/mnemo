using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class NoteBlockRowsTests
{
    private static Block Para(string text, string sid, params Block[] children) => new()
    {
        Type = BlockType.Text,
        Id = sid,
        Sid = sid,
        Spans = [InlineSpan.Plain(text)],
        Children = children.Length == 0 ? null : [.. children],
    };

    private static List<Block> Five() =>
        [Para("one", "aaaaa"), Para("two", "bbbbb", Para("in", "ccccc")), Para("three", "ddddd"), Para("four", "eeeee"), Para("five", "fffff")];

    private static NoteContentChange Change(int from, int removed, IReadOnlyList<Block> blocks, IReadOnlyList<Block> after) =>
        new(from, removed, after.Count, BlockSids.HashOf(after), blocks);

    private static async Task<Note> PutAsync(NoteSidMigrationHarness h, List<Block> blocks, string? id = null)
    {
        var note = new Note { Title = "Long", Blocks = blocks };
        if (id is not null)
            note.NoteId = id;
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.PutAsync(note)).Outcome);
        return (await h.Notes.GetNoteAsync(note.NoteId))!;
    }

    private static async Task<long> ExecuteAsync(NoteSidMigrationHarness h, string sql, string? note = null)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$note", note ?? "");
        return await cmd.ExecuteScalarAsync() is { } value ? Convert.ToInt64(value) : 0;
    }

    private static Task<long> RowsAsync(NoteSidMigrationHarness h, string note) =>
        ExecuteAsync(h, "SELECT (SELECT COUNT(*) FROM NoteBlocks WHERE NoteId = $note) + 100 * (SELECT COUNT(*) FROM NoteBlockOrder WHERE NoteId = $note);", note);

    private static string Json(IEnumerable<Block>? blocks) => JsonSerializer.Serialize(blocks);

    [Fact]
    public async Task A_long_note_reads_back_as_it_was_written()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var blocks = Five();
        blocks[2].Type = BlockType.Image;
        blocks[2].Payload = new ImagePayload("a.png", "alt", 320, "left");
        blocks[3].UnknownPayloadJson = """{"kind":"gallery","frames":[1,2]}""";
        var note = await PutAsync(h, blocks);

        Assert.Equal(105, await RowsAsync(h, note.NoteId));
        Assert.Equal(Json(blocks), Json(note.Blocks));
        Assert.Equal([0, 1, 2, 3, 4], note.Blocks!.Select(b => b.Order));
        await using var fresh = new NoteCommitStore(h.Logger, h.DatabasePath);
        Assert.Equal(Json(blocks), Json((await fresh.LoadAsync(note.NoteId)).Value!.Blocks));
    }

    [Fact]
    public async Task Distant_edits_do_not_rewrite_the_unchanged_blocks_between_them()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var ids = new SidGenerator();
        var taken = new HashSet<string>(StringComparer.Ordinal);
        var blocks = new List<Block>();
        for (var i = 0; i < 600; i++)
        {
            var id = ids.NextBlockSid(taken);
            taken.Add(id);
            blocks.Add(Para($"line {i}", id));
        }

        var note = await PutAsync(h, blocks);
        await ExecuteAsync(h, """
            CREATE TABLE Writes (Sid TEXT);
            CREATE TRIGGER CountUpdates AFTER UPDATE ON NoteBlocks BEGIN INSERT INTO Writes VALUES (new.Sid); END;
            """);
        blocks[10] = Para("first", blocks[10].Sid);
        blocks[210] = Para("last", blocks[210].Sid);
        var result = await h.Store.CommitChangeAsync(note.NoteId, Change(10, 201, blocks.GetRange(10, 201), blocks), note.Ver, "edits");

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        Assert.Equal(Json(blocks), Json((await h.Notes.GetNoteAsync(note.NoteId))!.Blocks));
        Assert.Equal(2, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes;"));
    }

    [Fact]
    public async Task A_missing_row_in_the_unchanged_middle_aborts_both_edits()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five(), "n1");
        await ExecuteAsync(h, "DELETE FROM NoteBlocks WHERE Sid = 'ddddd';");
        var blocks = Five();
        blocks[0] = Para("first", "aaaaa");
        blocks[4] = Para("last", "fffff");

        await Assert.ThrowsAsync<JsonException>(() =>
            h.Store.CommitChangeAsync(note.NoteId, Change(0, 5, blocks, blocks), note.Ver, "edits"));
        Assert.Equal(0, await ExecuteAsync(h, "SELECT COUNT(*) FROM NoteBlocks WHERE Value LIKE '%first%' OR Value LIKE '%last%';"));
    }

    [Fact]
    public async Task Typing_writes_the_block_and_leaves_the_order_list_alone()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());
        // A trigger sees every write including one that stores the same value.
        await ExecuteAsync(h, """
            CREATE TABLE Writes (What TEXT);
            CREATE TRIGGER W1 AFTER UPDATE ON NoteBlocks BEGIN INSERT INTO Writes VALUES (new.Sid); END;
            CREATE TRIGGER W2 AFTER INSERT ON NoteBlocks BEGIN INSERT INTO Writes VALUES ('new ' || new.Sid); END;
            CREATE TRIGGER W3 AFTER DELETE ON NoteBlocks BEGIN INSERT INTO Writes VALUES ('gone ' || old.Sid); END;
            CREATE TRIGGER W4 AFTER INSERT ON NoteBlockOrder BEGIN INSERT INTO Writes VALUES ('order'); END;
            """);

        var after = Five();
        after[1] = Para("two edited", "bbbbb", Para("in", "ccccc"));
        var typed = await h.Store.CommitChangeAsync(note.NoteId, Change(1, 1, [after[1]], after), note.Ver, "type");
        Assert.Equal(1, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes;"));
        Assert.Equal(1, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes WHERE What = 'bbbbb';"));

        var nested = Para("two edited", "bbbbb", Para("in", "ccccc"), Para("more", "ggggg"));
        after[1] = nested;
        await h.Store.CommitChangeAsync(note.NoteId, Change(1, 1, [nested], after), typed.Ver, "nest");
        Assert.Equal(1, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes WHERE What = 'order';"));

        Assert.Equal(Json(after.Select((b, i) => { b.Order = i; return b; })), Json((await h.Notes.GetNoteAsync(note.NoteId))!.Blocks));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public async Task Random_edits_end_in_the_same_note_as_without_rows(int seed)
    {
        await using var rows = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await using var plain = await NoteSidMigrationHarness.CreateAsync();
        var random = new Random(seed);
        var used = new SidGenerator();
        var taken = new HashSet<string>(StringComparer.Ordinal);
        Block New()
        {
            var block = Para($"t{random.Next()}", used.NextBlockSid(taken));
            taken.Add(block.Sid);
            if (random.Next(4) == 0)
                block.Children = [.. Enumerable.Range(0, random.Next(1, 4)).Select(_ => New())];
            return block;
        }
        List<Block> Copy(IEnumerable<Block> blocks) => JsonSerializer.Deserialize<List<Block>>(Json(blocks))!;

        var now = Enumerable.Range(0, 30).Select(_ => New()).ToList();
        const string id = "random";
        var ver = (await PutAsync(rows, Copy(now), id)).Ver;
        Assert.Equal(ver, (await PutAsync(plain, Copy(now), id)).Ver);

        for (var step = 0; step < 150; step++)
        {
            var from = random.Next(now.Count + 1);
            var removed = random.Next(Math.Min(6, now.Count - from + 1));
            var stretch = Copy(now.GetRange(from, removed));
            switch (random.Next(6))
            {
                case 0:
                    stretch.Insert(random.Next(stretch.Count + 1), New());
                    break;
                case 1 when stretch.Count > 0:
                    stretch.RemoveAt(random.Next(stretch.Count));
                    break;
                case 2:
                    stretch.Reverse();
                    break;
                case 3 when stretch.Count > 1:
                    // Nest the last block of the stretch in the first.
                    (stretch[0].Children ??= []).Add(stretch[^1]);
                    stretch.RemoveAt(stretch.Count - 1);
                    break;
                case 4 when stretch.Count > 0 && stretch[0].Children is { Count: > 0 } children:
                    // And out again.
                    stretch.Insert(1, children[^1]);
                    children.RemoveAt(children.Count - 1);
                    break;
                default:
                    foreach (var block in stretch)
                        block.Spans = [InlineSpan.Plain($"e{random.Next()}")];
                    break;
            }

            now = [.. now.Take(from), .. stretch, .. now.Skip(from + removed)];
            var results = new List<NoteCommitResult>();
            foreach (var h in new[] { rows, plain })
            {
                results.Add(step % 25 == 24
                    ? await h.Store.CommitAsync(id, Copy(now), ver, $"s{step}")
                    : await h.Store.CommitChangeAsync(id, Change(from, removed, Copy(stretch), now), ver, $"s{step}"));
            }
            Assert.Equal(new NoteCommitResult(NoteCommitOutcome.Applied, ver + 1), results[0]);
            Assert.Equal(results[1], results[0]);
            ver++;

            // Read after every step. The whole save does not number children. Numbers are therefore only compared
            // after a change.
            var fromRows = (await rows.Notes.GetNoteAsync(id))!;
            var fromPlain = (await plain.Notes.GetNoteAsync(id))!;
            Assert.Equal(now.Select(b => b.Sid), fromRows.Blocks!.Select(b => b.Sid));
            if (step % 25 != 24)
                Assert.Equal(Json(fromPlain.Blocks), Json(fromRows.Blocks));
            Assert.Equal(100 + now.Count, await RowsAsync(rows, id));
        }
    }

    [Fact]
    public async Task A_change_that_does_not_fit_writes_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());
        var five = Five();
        NoteContentChange[] changes =
        [
            Change(-1, 0, [], five),
            Change(4, 2, [], five[..3]),
            Change(int.MaxValue, 1, [], five),
            // The count fits and the order does not.
            Change(0, 1, [Para("x", "aaaaa")], [five[1], five[0], .. five[2..]]),
            // A sid that a block outside the change has, at the top level and inside one.
            Change(0, 1, [Para("x", "eeeee")], [Para("x", "eeeee"), .. five[1..]]),
            Change(0, 1, [Para("x", "aaaaa", Para("y", "ccccc"))], five),
            Change(3, 0, [Para("x", "ccccc")], [.. five[..3], Para("x", "ccccc"), .. five[3..]]),
        ];

        foreach (var change in changes)
            Assert.Equal(new NoteCommitResult(NoteCommitOutcome.Mismatch, note.Ver), await h.Store.CommitChangeAsync(note.NoteId, change, note.Ver, "req"));

        Assert.Equal(Json(note.Blocks), Json((await h.Notes.GetNoteAsync(note.NoteId))!.Blocks));
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.CommitAsync(note.NoteId, five, note.Ver, "req")).Outcome);
    }

    [Fact]
    public async Task A_change_that_meets_a_row_the_list_does_not_name_writes_nothing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five(), "n1");
        await ExecuteAsync(h, "INSERT INTO NoteBlocks (NoteId, Sid, Value) VALUES ('n1', 'zzzzz', '{}');");
        var five = Five();
        var change = Change(5, 0, [Para("six", "zzzzz")], [.. five, Para("six", "zzzzz")]);

        Assert.Equal(new NoteCommitResult(NoteCommitOutcome.Mismatch, note.Ver), await h.Store.CommitChangeAsync("n1", change, note.Ver, "req"));
        Assert.Equal(Json(note.Blocks), Json((await h.Notes.GetNoteAsync("n1"))!.Blocks));
        Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.CommitAsync("n1", [.. five, Para("six", "zzzzz")], note.Ver, "req")).Outcome);
        Assert.Equal(["one", "two", "three", "four", "five", "six"], (await h.Notes.GetNoteAsync("n1"))!.Blocks!.Select(b => b.Content));
    }

    [Fact]
    public async Task A_note_stored_as_one_value_moves_to_rows_on_its_next_save_and_not_before()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        // Written the way 0.9 writes it.
        var old = await h.SeedAsync(new Note { Title = "Old", Sid = "abcdefgh", Ver = 3, Blocks = Five() });
        Assert.Equal(Json(old.Blocks), Json((await h.Notes.GetNoteAsync(old.NoteId))!.Blocks));
        await h.Store.EditTagsAsync(old.NoteId, ["tag"], []);
        Assert.Equal(0, await RowsAsync(h, old.NoteId));

        var after = Five();
        after[4] = Para("five edited", "fffff");
        var result = await h.Store.CommitChangeAsync(old.NoteId, Change(4, 1, [after[4]], after), 3, "req");

        Assert.Equal(new NoteCommitResult(NoteCommitOutcome.Applied, 4), result);
        Assert.Equal(105, await RowsAsync(h, old.NoteId));
        var stored = (await h.Notes.GetNoteAsync(old.NoteId))!;
        Assert.Equal(["one", "two", "three", "four", "five edited"], stored.Blocks!.Select(b => b.Content));
        Assert.Equal(("Old", "tag"), (stored.Title, Assert.Single(stored.Tags)));
    }

    [Fact]
    public async Task A_note_without_blocks_has_no_rows_and_keeps_its_old_text()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = new Note { Title = "Old", Content = "markdown", Blocks = null };
        await h.Store.PutAsync(note);
        Assert.Null((await h.Notes.GetNoteAsync(note.NoteId))!.Blocks);
        Assert.Equal("markdown", (await h.Notes.GetNoteAsync(note.NoteId))!.Content);

        var filled = await PutAsync(h, Five(), "full");
        await h.Store.CommitAsync("full", [], filled.Ver, "empty");

        Assert.Equal(0, await RowsAsync(h, "full"));
        Assert.Empty((await h.Notes.GetNoteAsync("full"))!.Blocks!);
    }

    [Fact]
    public async Task A_whole_save_writes_only_the_rows_that_differ()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());
        await ExecuteAsync(h, """
            CREATE TABLE Writes (What TEXT);
            CREATE TRIGGER W1 AFTER UPDATE ON NoteBlocks BEGIN INSERT INTO Writes VALUES (new.Sid); END;
            CREATE TRIGGER W2 AFTER INSERT ON NoteBlocks BEGIN INSERT INTO Writes VALUES ('new'); END;
            CREATE TRIGGER W3 AFTER DELETE ON NoteBlocks BEGIN INSERT INTO Writes VALUES (old.Sid); END;
            """);
        var after = Five();
        after[0] = Para("one edited", "aaaaa");
        after.RemoveAt(4);

        await h.Store.CommitAsync(note.NoteId, after, note.Ver, "req");

        Assert.Equal(2, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes;"));
        Assert.Equal(2, await ExecuteAsync(h, "SELECT COUNT(*) FROM Writes WHERE What IN ('aaaaa', 'fffff');"));
        Assert.Equal(["one edited", "two", "three", "four"], (await h.Notes.GetNoteAsync(note.NoteId))!.Blocks!.Select(b => b.Content));
    }

    [Fact]
    public async Task Notes_get_rows_once_the_database_is_copied_and_the_copy_goes_after_a_month()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await PutAsync(h, Five(), "n1");
        Assert.Equal(0, await RowsAsync(h, "n1"));
        var start = new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero);

        await h.Store.EnableBlockRowsAsync(new FixedTime(start));
        await h.Store.CommitAsync("n1", Five()[..3], note.Ver, "req");

        Assert.Equal(103, await RowsAsync(h, "n1"));
        var copy = Assert.Single(Directory.GetFiles(h.BackupDirectory));
        // The copy opens in a version that does not know rows.
        var old = new SqliteStorageProvider(h.Logger, copy);
        Assert.Equal(Json(note.Blocks), Json((await old.LoadAsync<Note>("note_n1")).Value!.Blocks));
        SqliteTestPools.ClearPoolFor(copy);

        await using (var next = new NoteCommitStore(h.Logger, h.DatabasePath))
            await next.EnableBlockRowsAsync(new FixedTime(start.AddDays(29)));
        Assert.Equal([copy], Directory.GetFiles(h.BackupDirectory));

        await using var later = new NoteCommitStore(h.Logger, h.DatabasePath);
        await later.EnableBlockRowsAsync(new FixedTime(start.AddDays(31)));
        Assert.Empty(Directory.GetFiles(h.BackupDirectory));
        await later.PutAsync(new Note { NoteId = "n2", Blocks = Five() });
        Assert.Equal(105, await RowsAsync(h, "n2"));
    }

    [Fact]
    public async Task Only_old_copies_of_this_kind_are_deleted()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await PutAsync(h, Five(), "n1");
        Directory.CreateDirectory(h.BackupDirectory);
        string[] stay = ["mnemo-pre-sid-20260101-000000.db", "mnemo-pre-library-20260101-000000.db",
            "mnemo-pre-rows-20261201-000000-a.db", "mnemo-pre-rows-20261210-120000-b.db.partial", "mnemo-pre-rows-mine.db"];
        string[] go = ["mnemo-pre-rows-20261101-000000-c.db", "mnemo-pre-rows-20261209-000000-d.db.partial"];
        foreach (var name in stay.Concat(go))
            await File.WriteAllTextAsync(Path.Combine(h.BackupDirectory, name), name);

        await h.Store.EnableBlockRowsAsync(new FixedTime(new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero)));

        var left = Directory.GetFiles(h.BackupDirectory).Select(Path.GetFileName).ToList();
        Assert.Equal(stay.Length + 1, left.Count);
        Assert.Subset(left.ToHashSet(), stay.ToHashSet<string?>());
        Assert.Single(left, name => name!.StartsWith("mnemo-pre-rows-20261211-080000-", StringComparison.Ordinal) && name.EndsWith(".db", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Two_instances_that_start_together_each_leave_a_whole_copy()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        var note = await PutAsync(h, Five(), "n1");
        await using var other = new NoteCommitStore(h.Logger, h.DatabasePath);
        var time = new FixedTime(new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero));

        await Task.WhenAll(Task.Run(() => h.Store.EnableBlockRowsAsync(time)), Task.Run(() => other.EnableBlockRowsAsync(time)));
        await PutAsync(h, Five(), "n1");
        await other.PutAsync(new Note { NoteId = "n2", Blocks = Five() });

        Assert.Equal((105, 105), (await RowsAsync(h, "n1"), await RowsAsync(h, "n2")));
        var copies = Directory.GetFiles(h.BackupDirectory);
        Assert.InRange(copies.Length, 1, 2);
        foreach (var copy in copies)
        {
            Assert.Equal(Json(note.Blocks), Json((await new SqliteStorageProvider(h.Logger, copy).LoadAsync<Note>("note_n1")).Value!.Blocks));
            SqliteTestPools.ClearPoolFor(copy);
        }
    }

    [Fact]
    public async Task Notes_keep_one_value_when_the_copy_fails()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();
        await PutAsync(h, Five(), "n1");
        // A file where the folder belongs.
        await File.WriteAllTextAsync(h.BackupDirectory, "");

        await h.Store.EnableBlockRowsAsync();
        await PutAsync(h, Five(), "n1");
        Assert.Equal(0, await RowsAsync(h, "n1"));

        File.Delete(h.BackupDirectory);
        await h.Store.EnableBlockRowsAsync();
        await PutAsync(h, Five(), "n1");
        Assert.Equal(105, await RowsAsync(h, "n1"));
    }

    [Fact]
    public async Task A_profile_without_notes_is_not_copied()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync();

        await h.Store.EnableBlockRowsAsync();
        await PutAsync(h, Five(), "n1");

        Assert.False(Directory.Exists(h.BackupDirectory));
        Assert.Equal(105, await RowsAsync(h, "n1"));
    }

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    [Fact]
    public async Task Metadata_tags_summaries_heights_and_search_work_on_a_note_with_rows()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());

        await h.Store.UpdateMetadataAsync(note.NoteId, NoteMetadata.FromNote(note) with { Title = "Renamed" });
        await h.Store.EditTagsAsync(note.NoteId, ["a", "b"], []);
        await h.Store.RenameTagAsync(note.NoteId, "a", "c");
        Assert.True(await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 700, [new BlockHeightRow("ddddd", 1, 40), new BlockHeightRow("zzzzz", 1, 40)], 1));

        var stored = (await h.Notes.GetNoteAsync(note.NoteId))!;
        Assert.Equal("Renamed", stored.Title);
        Assert.Equal(["c", "b"], stored.Tags);
        Assert.Equal(Json(note.Blocks), Json(stored.Blocks));
        Assert.Equal(note.Ver, stored.Ver);
        Assert.Equal("Renamed", Assert.Single(await h.Notes.GetAllNoteSummariesAsync()).Title);
        Assert.Equal("ddddd", Assert.Single((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 700))!).Sid);
        Assert.Equal(Json(note.Blocks), Json((await h.Store.ReadNotesAsync([note.NoteId]))[note.NoteId].Blocks));
    }

    [Fact]
    public async Task Trash_restores_a_note_with_rows_and_purge_and_delete_remove_only_its_own()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        // The same sids in every note.
        var note = await PutAsync(h, Five(), "n1");
        await PutAsync(h, Five(), "n2");
        await PutAsync(h, Five(), "n3");

        await h.Store.CaptureNoteAsync("n1", "entry");
        Assert.Null(await h.Notes.GetNoteAsync("n1"));
        await h.Store.RestoreNoteAsync("entry");
        Assert.Equal(Json(note.Blocks), Json((await h.Notes.GetNoteAsync("n1"))!.Blocks));

        await h.Store.CaptureNoteAsync("n1", "again");
        await h.Store.PurgeNoteAsync("again");
        Assert.True(await h.Store.DeleteAsync("n2"));

        Assert.Equal(0, await RowsAsync(h, "n1"));
        Assert.Equal(0, await RowsAsync(h, "n2"));
        Assert.Equal(Json(note.Blocks), Json((await h.Notes.GetNoteAsync("n3"))!.Blocks));
    }

    [Theory]
    [InlineData("DELETE FROM NoteBlocks WHERE Sid = 'ddddd';")]
    [InlineData("DELETE FROM NoteBlockOrder;")]
    [InlineData("""UPDATE NoteBlockOrder SET Sids = '["aaaaa"]';""")]
    [InlineData("UPDATE NoteBlocks SET Value = '{' WHERE Sid = 'ddddd';")]
    [InlineData("UPDATE NoteBlocks SET Value = 'null' WHERE Sid = 'ddddd';")]
    [InlineData("""UPDATE Storage SET Value = json_set(Value, '$.Blocks', json('{}')) WHERE Key = 'note_n1';""")]
    [InlineData("""UPDATE Storage SET Value = json_set(Value, '$.Blocks.Rows', -1) WHERE Key = 'note_n1';""")]
    public async Task A_note_with_a_damaged_row_fails_to_read_and_is_not_written_over(string damage)
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await PutAsync(h, Five(), "n1");
        await PutAsync(h, Five(), "n2");
        await ExecuteAsync(h, damage + "SELECT 1;");
        // Deleting the whole order table damages the second note as well.
        await PutAsync(h, Five(), "n3");
        var left = await ExecuteAsync(h, "SELECT COUNT(*) FROM NoteBlocks WHERE NoteId = 'n1';");

        Assert.IsType<JsonException>((await h.Store.LoadAsync("n1")).Exception, exactMatch: false);
        Assert.Null(await h.Notes.GetNoteAsync("n1"));
        await Assert.ThrowsAnyAsync<JsonException>(() => h.Store.PutAsync(new Note { NoteId = "n1", Blocks = [Para("import", "aaaaa")] }));
        Assert.Equal(left, await ExecuteAsync(h, "SELECT COUNT(*) FROM NoteBlocks WHERE NoteId = 'n1';"));

        // One such note does not stop search or the list.
        Assert.Contains("n3", (await h.Store.ReadNotesAsync(["n1", "n2", "n3"])).Keys);
        Assert.DoesNotContain("n1", (await h.Store.ReadNotesAsync(["n1", "n2", "n3"])).Keys);
        Assert.Contains(await h.Notes.GetAllNotesAsync(), note => note.NoteId == "n3");
    }

    [Fact]
    public async Task A_save_that_fails_halfway_leaves_the_stored_note()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five(), "n1");
        // The block before this one is already written when the save gets to it.
        await ExecuteAsync(h, "CREATE TRIGGER Stop BEFORE DELETE ON NoteBlocks WHEN old.Sid = 'ddddd' BEGIN SELECT RAISE(ABORT, 'stop'); END;");
        var after = Five();
        after[1] = Para("edited", "bbbbb");
        after.RemoveAt(2);

        await Assert.ThrowsAnyAsync<SqliteException>(() => h.Store.CommitChangeAsync("n1", Change(1, 2, [after[1]], after), note.Ver, "req"));
        await Assert.ThrowsAnyAsync<SqliteException>(() => h.Store.CommitAsync("n1", after, note.Ver, "req"));

        var stored = (await h.Notes.GetNoteAsync("n1"))!;
        Assert.Equal((note.Ver, Json(note.Blocks)), (stored.Ver, Json(stored.Blocks)));
    }

    [Fact]
    public async Task A_reader_that_does_not_know_rows_fails_and_never_sees_an_empty_note()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());

        var old = await h.Storage.LoadAsync<Note>($"note_{note.NoteId}");

        Assert.False(old.IsSuccess);
        Assert.IsType<JsonException>(old.Exception, exactMatch: false);
    }

    [Fact]
    public async Task Rows_left_by_a_version_that_purged_only_the_note_are_dropped_on_start_and_never_come_back()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await PutAsync(h, Five(), "n1");
        var kept = await PutAsync(h, Five(), "n2");
        await h.Storage.DeleteAsync("note_n1");
        await PutAsync(h, [Para("a", "bbbbb"), Para("b", "ddddd"), Para("c", "ggggg"), Para("d", "hhhhh")], "n1");
        Assert.Equal(104, await RowsAsync(h, "n1"));
        Assert.Equal(["a", "b", "c", "d"], (await h.Notes.GetNoteAsync("n1"))!.Blocks!.Select(b => b.Content));

        // What 0.9 does when it purges.
        await h.Storage.DeleteAsync("note_n1");
        await h.Storage.SaveAsync("notes_index", new List<string> { "n2" });
        await using var next = new NoteCommitStore(h.Logger, h.DatabasePath, blockRows: true);
        await next.InitializeAsync();

        Assert.Equal(0, await RowsAsync(h, "n1"));
        Assert.Equal(Json(kept.Blocks), Json((await next.LoadAsync("n2")).Value!.Blocks));
    }

    [Theory]
    [InlineData("UPDATE Storage SET Value = '{' WHERE Key = 'note_n1';")]
    [InlineData("DELETE FROM Storage WHERE Key = 'note_n1';")]
    [InlineData("DELETE FROM Storage WHERE Key = 'notes_index';")]
    [InlineData("UPDATE Storage SET Value = '{' WHERE Key = 'notes_index'; DELETE FROM Storage WHERE Key = 'note_n1';")]
    public async Task Rows_of_a_damaged_note_are_kept_on_start(string damage)
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await PutAsync(h, Five(), "n1");
        await ExecuteAsync(h, damage);

        await using var next = new NoteCommitStore(h.Logger, h.DatabasePath);
        await next.InitializeAsync();

        Assert.Equal(105, await RowsAsync(h, "n1"));
    }

    [Fact]
    public async Task A_read_during_saves_never_mixes_two_versions()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        string[] sids = [.. Enumerable.Range(0, 300).Select(i => $"b{Sid.Alphabet[i / 30]}{Sid.Alphabet[i % 30]}bb")];
        // Every block holds the version it was saved in.
        List<Block> At(long ver) => [.. sids.Select(sid => Para($"v{ver}", sid))];
        var note = await PutAsync(h, At(1), "n1");
        var ver = note.Ver;
        await h.Store.CommitAsync("n1", At(ver + 1), ver, "start");
        ver++;

        using var done = new CancellationTokenSource();
        var reads = Task.Run(async () =>
        {
            var seen = new HashSet<long>();
            while (!done.IsCancellationRequested)
            {
                var loaded = (await h.Store.LoadAsync("n1")).Value!;
                Assert.All(loaded.Blocks!, block => Assert.Equal($"v{loaded.Ver}", block.Content));
                var searched = (await h.Store.ReadNotesAsync(["n1"]))["n1"];
                Assert.All(searched.Blocks!, block => Assert.Equal($"v{searched.Ver}", block.Content));
                seen.Add(loaded.Ver);
            }
            return seen.Count;
        });
        for (var i = 0; i < 150; i++, ver++)
        {
            var next = At(ver + 1);
            Assert.Equal(NoteCommitOutcome.Applied, (await h.Store.CommitChangeAsync("n1", Change(0, next.Count, next, next), ver, $"r{i}")).Outcome);
        }
        await done.CancelAsync();

        Assert.True(await reads > 1);
    }

    [Fact]
    public async Task A_note_opens_while_another_connection_is_writing()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        var note = await PutAsync(h, Five());
        await h.Store.WriteBlockHeightsAsync(note.NoteId, 1, 700, [new BlockHeightRow("ddddd", 1, 40)], 1);
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var tx = connection.BeginTransaction();

        Assert.True((await h.Store.LoadAsync(note.NoteId).WaitAsync(TimeSpan.FromSeconds(3))).IsSuccess);
        Assert.Single((await h.Store.ReadBlockHeightsAsync(note.NoteId, 1, 700).WaitAsync(TimeSpan.FromSeconds(3)))!);
    }
}
