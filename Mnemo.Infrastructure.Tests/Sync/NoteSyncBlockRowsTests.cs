using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Tests.Notes;
using Mnemo.Sync;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>
/// The note scan on a profile that keeps notes as block rows. A note the scan cannot read is left
/// out, and a note left out is sent to every device as deleted.
/// </summary>
public sealed class NoteSyncBlockRowsTests
{
    private static NoteSyncAdapter Adapter(NoteSidMigrationHarness h) =>
        new(h.Notes, h.Folders, null!, h.Storage, h.Store, h.Store);

    private static Block Para(string id, string text, params Block[] children) => new()
    {
        Id = id,
        Type = BlockType.Text,
        Spans = { InlineSpan.Plain(text) },
        Children = children.Length == 0 ? null : [.. children],
    };

    private static Note Long(string id) => new()
    {
        NoteId = id,
        Title = "Cells",
        CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        Blocks = [Para("b1", "mitosis"), Para("b2", "meiosis", Para("b3", "prophase")), Para("b4", "anaphase")],
    };

    private static async Task<string> StoredBodyAsync(NoteSidMigrationHarness h, string id) =>
        NoteSyncAdapter.Project((await h.Notes.GetNoteAsync(id))!);

    [Fact]
    public async Task A_note_kept_as_block_rows_is_scanned_with_all_its_blocks()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await h.Notes.SaveNoteAsync(Long("n1"));

        var entity = Assert.Single(await Adapter(h).ScanAsync(default));

        Assert.Equal("n1", entity.Id);
        Assert.Equal(await StoredBodyAsync(h, "n1"), entity.Body);
        Assert.Contains("prophase", entity.Body);
        Assert.Contains("anaphase", entity.Body);
    }

    [Fact]
    public async Task A_partial_scan_reads_a_block_row_note_too()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await h.Notes.SaveNoteAsync(Long("n1"));
        await h.Notes.SaveNoteAsync(Long("n2"));

        var entity = Assert.Single(await Adapter(h).ScanAsync(new HashSet<string> { "n2" }, default));

        Assert.Equal(await StoredBodyAsync(h, "n2"), entity.Body);
    }

    [Fact]
    public async Task A_note_still_stored_whole_is_scanned_beside_block_row_notes()
    {
        await using var h = await NoteSidMigrationHarness.CreateAsync(blockRows: true);
        await h.SeedAsync(Long("legacy"));
        await h.Notes.SaveNoteAsync(Long("rows"));

        var scanned = await Adapter(h).ScanAsync(default);

        Assert.Equal(["legacy", "rows"], scanned.Select(e => e.Id));
        Assert.Equal(await StoredBodyAsync(h, "legacy"), scanned[0].Body);
        Assert.Equal(await StoredBodyAsync(h, "rows"), scanned[1].Body);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task A_note_round_trips_between_block_row_and_whole_stores(bool fromRows, bool toRows)
    {
        await using var from = await NoteSidMigrationHarness.CreateAsync(blockRows: fromRows);
        await using var to = await NoteSidMigrationHarness.CreateAsync(blockRows: toRows);
        await from.Notes.SaveNoteAsync(Long("n1"));
        var sent = Assert.Single(await Adapter(from).ScanAsync(default));

        var applied = await Adapter(to).ApplyAsync(sent.Id, sent.Body, null, default);

        Assert.Equal(SyncApplyStatus.Applied, applied.Status);
        Assert.Equal(sent.Body, applied.StoredBody);
        Assert.Equal(sent.Body, Assert.Single(await Adapter(to).ScanAsync(default)).Body);

        // An edit made on the receiving side goes back the same way.
        var edited = (await to.Notes.GetNoteAsync("n1"))!;
        edited.Blocks![2].Spans = [InlineSpan.Plain("telophase")];
        await to.Notes.SaveNoteAsync(edited);
        var back = Assert.Single(await Adapter(to).ScanAsync(default));
        var returned = await Adapter(from).ApplyAsync(back.Id, back.Body, sent.Body, default);
        Assert.Equal(SyncApplyStatus.Applied, returned.Status);
        Assert.Equal(back.Body, Assert.Single(await Adapter(from).ScanAsync(default)).Body);
        Assert.Contains("telophase", back.Body);
    }
}
