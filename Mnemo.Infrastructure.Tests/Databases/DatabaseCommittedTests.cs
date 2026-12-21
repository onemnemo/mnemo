using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// When <c>DatabaseStore.Committed</c> is raised: once after each covered write that changed something,
/// with the writer's origin, and never for a no-op, a refused write or a rollback.
/// </summary>
public sealed class DatabaseCommittedTests
{
    private sealed class Seen
    {
        private readonly object _gate = new();
        private readonly List<DatabaseCommit> _commits = [];

        public IReadOnlyList<string?> Origins
        {
            get
            {
                lock (_gate)
                    return [.. _commits.Select(c => c.Origin)];
            }
        }

        public IReadOnlyList<string?> Databases
        {
            get
            {
                lock (_gate)
                    return [.. _commits.Select(c => c.DatabaseId)];
            }
        }

        public void Add(DatabaseCommit commit)
        {
            lock (_gate)
                _commits.Add(commit);
        }
    }

    private static async Task<(NoteStoreKit Kit, Seen Seen, ChangeOriginAccessor Origin)> SeedAsync()
    {
        var origin = new ChangeOriginAccessor();
        var kit = new NoteStoreKit(origin: origin);
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), NewNote("host", "Tasks page"), NewRows(3));
        Assert.True(created.IsSuccess, created.ErrorMessage);

        var seen = new Seen();
        kit.Databases.Committed += (_, commit) => seen.Add(commit);
        return (kit, seen, origin);
    }

    [Fact]
    public async Task Each_covered_write_raises_once_with_the_origin()
    {
        var (kit, seen, origin) = await SeedAsync();
        await using var _ = kit;
        using var window = origin.Use("window-a");

        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-2"), NewNote("host-2"), NewRows(1, "other"));
        Assert.Equal(1, seen.Origins.Count);

        await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "added"), afterRowId: null);
        Assert.Equal(2, seen.Origins.Count);

        await kit.Databases.PlaceRowAsync("row-2", "p8w2n5qr", null, "row-0");
        Assert.Equal(3, seen.Origins.Count);

        await kit.Databases.UpdateAsync("db-1", d => d with { Title = "Renamed" });
        Assert.Equal(4, seen.Origins.Count);

        await kit.Databases.UpdateRowAsync("row-0", r => r with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new OptionCell("status", "opt11111") } });
        Assert.Equal(5, seen.Origins.Count);

        Assert.True(created.IsSuccess);
        Assert.All(seen.Origins, o => Assert.Equal("window-a", o));
        Assert.Equal<string?[]>(["db-2", "db-1", "db-1", "db-1", "db-1"], [.. seen.Databases]);
    }

    [Fact]
    public async Task A_write_with_no_origin_raises_with_null()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        await kit.Databases.UpdateAsync("db-1", d => d with { Title = "Renamed" });

        Assert.Equal<string?[]>([null], [.. seen.Origins]);
    }

    [Fact]
    public async Task A_no_op_raises_nothing()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        await kit.Databases.UpdateAsync("db-1", d => d with { });
        await kit.Databases.UpdateAsync("db-1", _ => null);
        await kit.Databases.UpdateAsync("missing", d => d with { Title = "x" });
        await kit.Databases.UpdateRowAsync("row-0", r => r with { });
        await kit.Databases.UpdateRowAsync("row-0", _ => null);
        await kit.Databases.UpdateRowAsync("missing", r => r with { });
        await kit.Databases.CreateRowsAsync("db-1", [], afterRowId: null);

        Assert.Empty(seen.Origins);
    }

    [Fact]
    public async Task A_refused_write_raises_nothing()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        var taken = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), NewNote("host-3"), NewRows(1, "x"));
        var noDatabase = await kit.Databases.CreateRowsAsync("missing", NewRows(1, "y"), afterRowId: null);
        var noNeighbour = await kit.Databases.CreateRowsAsync("db-1", NewRows(1, "z"), afterRowId: "nope");
        var moveMissing = await kit.Databases.PlaceRowAsync("missing", "p8w2n5qr", null, null);
        var moveNeighbour = await kit.Databases.PlaceRowAsync("row-0", "p8w2n5qr", "nope", null);

        Assert.False(taken.IsSuccess);
        Assert.False(noDatabase.IsSuccess);
        Assert.False(noNeighbour.IsSuccess);
        Assert.False(moveMissing.IsSuccess);
        Assert.False(moveNeighbour.IsSuccess);
        Assert.Empty(seen.Origins);
    }

    [Fact]
    public async Task A_rolled_back_write_raises_nothing()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            kit.Databases.UpdateAsync("db-1", _ => throw new InvalidOperationException("fails")));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            kit.Databases.UpdateRowAsync("row-0", _ => throw new InvalidOperationException("fails")));
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            kit.Databases.CreateRowsAsync("db-1", NewRows(2, "late"), afterRowId: null, cancellationToken: cancelled.Token));

        Assert.Empty(seen.Origins);
    }

    [Fact]
    public async Task A_write_that_fails_after_the_row_update_ran_raises_nothing()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;
        await kit.ExecAsync("CREATE TRIGGER RefuseRowUpdate BEFORE UPDATE ON DatabaseRows BEGIN SELECT RAISE(ABORT, 'refused'); END");

        await Assert.ThrowsAnyAsync<Exception>(() =>
            kit.Databases.UpdateRowAsync("row-0", r => r with { Values = new Dictionary<string, CellValue> { ["k3m9x2ab"] = new OptionCell("status", "opt11111") } }));

        Assert.Empty(seen.Origins);
        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows WHERE NoteId = 'row-0' AND ValuesJson LIKE '%opt11111%'"));
    }

    [Fact]
    public async Task A_throwing_handler_does_not_fail_the_write_and_is_logged()
    {
        var (kit, _, _) = await SeedAsync();
        await using var _ = kit;
        kit.Databases.Committed += (_, _) => throw new InvalidOperationException("handler");

        var updated = await kit.Databases.UpdateAsync("db-1", d => d with { Title = "Renamed" });

        Assert.Equal("Renamed", updated!.Title);
        Assert.Equal("Renamed", (await kit.Databases.GetAsync("db-1"))!.Title);
        Assert.Single(kit.Logger.Errors, e => e.Contains("commit handler failed"));
    }

    [Fact]
    public async Task Repair_raises_once_when_it_wrote_and_nothing_when_it_did_not()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        await kit.Databases.RepairAsync();
        Assert.Empty(seen.Origins);

        await kit.ExecAsync("UPDATE Databases SET InHostBody = 0 WHERE Id = 'db-1'");
        await kit.ExecAsync("UPDATE DatabaseRows SET Title = 'stale' WHERE NoteId = 'row-1'");
        await kit.Databases.RepairAsync();
        Assert.Equal(1, seen.Origins.Count);

        await kit.Databases.RepairAsync();
        Assert.Equal(1, seen.Origins.Count);
    }

    [Fact]
    public async Task The_bookkeeping_of_a_note_save_raises_nothing()
    {
        var (kit, seen, _) = await SeedAsync();
        await using var _ = kit;

        await kit.Notes.PutAsync(NewNote("host", "Tasks page renamed"));
        await kit.Notes.PutAsync(NewNote("row-1", "Row renamed"));

        Assert.Empty(seen.Origins);
    }
}
