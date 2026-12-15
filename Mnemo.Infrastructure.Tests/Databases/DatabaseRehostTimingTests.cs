using System.Diagnostics;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>
/// Skipped unless <c>MNEMO_DB_TIMING=1</c> so the suite does not pay for a twelve thousand note profile.
/// </summary>
internal sealed class DatabaseTimingFactAttribute : FactAttribute
{
    public DatabaseTimingFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("MNEMO_DB_TIMING") != "1")
            Skip = "Set MNEMO_DB_TIMING=1 to run the holder search timing.";
    }
}

/// <summary>
/// Times the holder search inside the participant on a profile of 2,000 ordinary notes and a database with 10,000
/// stored rows. The same run checks that the holder was found and nothing else changed.
/// </summary>
public sealed class DatabaseRehostTimingTests(ITestOutputHelper output)
{
    private const int OrdinaryNotes = 2_000;
    private const int Rows = 10_000;

    private static List<Block> Body(int seed) =>
    [
        new() { Type = BlockType.Text, Spans = [InlineSpan.Plain($"Paragraph one of note {seed}. " + new string('x', 400))] },
        new() { Type = BlockType.Text, Spans = [InlineSpan.Plain($"Paragraph two of note {seed}. " + new string('y', 400))] },
    ];

    private static Block DatabaseBlock(string databaseId) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(databaseId),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    private static async Task<NoteStoreKit> SeedAsync()
    {
        var kit = new NoteStoreKit();
        var host = NewNote("a", "Host");
        host.Blocks = [DatabaseBlock("db-1")];
        var rows = Enumerable.Range(0, Rows).Select(i =>
        {
            var note = NewNote($"row-{i}", $"Row {i}");
            note.Blocks = Body(i);
            return new NewRow(note);
        }).ToList();
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), host, rows);
        Assert.True(created.IsSuccess, created.ErrorMessage);

        for (var i = 0; i < OrdinaryNotes; i++)
        {
            var note = NewNote($"plain-{i}", $"Plain {i}");
            note.Blocks = Body(i);
            await kit.Notes.PutAsync(note);
        }

        var holder = NewNote("b", "Holder");
        holder.Blocks = [DatabaseBlock("db-1")];
        var put = await kit.Notes.PutAsync(holder);
        Assert.Equal(NoteCommitOutcome.Applied, put.Outcome);
        return kit;
    }

    private static async Task<Dictionary<string, string>> SnapshotAsync(NoteStoreKit kit)
    {
        await kit.Notes.InitializeAsync();
        var snapshot = new Dictionary<string, string>(StringComparer.Ordinal);
        await using var connection = new SqliteConnection($"Data Source={kit.DatabasePath}");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Key, Value FROM Storage WHERE Key LIKE 'note\\_%' ESCAPE '\\' AND Key NOT LIKE 'note\\_folder\\_%' ESCAPE '\\'";
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            snapshot[reader.GetString(0)] = reader.GetString(1);
        return snapshot;
    }

    private sealed class TimingParticipant(INoteWriteParticipant inner) : INoteWriteParticipant
    {
        public List<double> Written { get; } = [];

        public List<double> Expanded { get; } = [];

        public async Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
        {
            var watch = Stopwatch.StartNew();
            await inner.OnNoteWrittenAsync(connection, transaction, note, cancellationToken);
            Written.Add(watch.Elapsed.TotalMilliseconds);
        }

        public async Task<DestroyExpansion> ExpandDestroySetAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> ids, string? purgingEntryId, CancellationToken cancellationToken)
        {
            var watch = Stopwatch.StartNew();
            var expansion = await inner.ExpandDestroySetAsync(connection, transaction, ids, purgingEntryId, cancellationToken);
            Expanded.Add(watch.Elapsed.TotalMilliseconds);
            return expansion;
        }

        public Task OnNotesDestroyedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> destroyed, IReadOnlyCollection<string> detached, IReadOnlyCollection<string> databases, CancellationToken cancellationToken) =>
            inner.OnNotesDestroyedAsync(connection, transaction, destroyed, detached, databases, cancellationToken);

        public Task<IReadOnlySet<string>> FindOwnedNotesAsync(SqliteConnection connection, SqliteTransaction? transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken) =>
            inner.FindOwnedNotesAsync(connection, transaction, noteIds, cancellationToken);
    }

    [DatabaseTimingFact]
    public async Task The_holder_search_at_destroy_time_finds_the_holder_and_changes_nothing_else()
    {
        await using var kit = await SeedAsync();
        Assert.Equal(Rows, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(Rows + OrdinaryNotes + 2, (await kit.IndexAsync()).Count);
        var participant = kit.Notes.Participant!;

        var rolledBack = new List<double>();
        for (var run = 0; run < 5; run++)
        {
            await kit.Notes.InitializeAsync();
            await using var connection = new SqliteConnection($"Data Source={kit.DatabasePath}");
            await connection.OpenAsync();
            await using var tx = (SqliteTransaction)await connection.BeginTransactionAsync();
            var watch = Stopwatch.StartNew();
            var expansion = await participant.ExpandDestroySetAsync(connection, tx, ["a"], null, CancellationToken.None);
            watch.Stop();
            rolledBack.Add(watch.Elapsed.TotalMilliseconds);

            Assert.Equal(["a"], expansion.Destroy);
            Assert.Empty(expansion.Databases);
            Assert.Empty(expansion.Detached);
            await tx.RollbackAsync();
        }

        Assert.Equal("a", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));

        var before = await SnapshotAsync(kit);
        var timing = new TimingParticipant(participant);
        kit.Notes.AttachParticipant(timing);
        await kit.Notes.CaptureNoteAsync("a", "e1");
        var purge = Stopwatch.StartNew();
        await kit.Notes.PurgeNoteAsync("e1");
        purge.Stop();
        kit.Notes.AttachParticipant(participant);

        var after = await SnapshotAsync(kit);
        Assert.Equal("b", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT COUNT(*) FROM Databases"));
        Assert.Equal(Rows, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(before.Count - 1, after.Count);
        Assert.False(after.ContainsKey("note_a"));
        foreach (var (key, value) in after)
            Assert.Equal(before[key], value);
        Assert.Equal(Rows + OrdinaryNotes + 1, (await kit.IndexAsync()).Count);

        var single = Assert.Single(timing.Expanded);
        rolledBack.Sort();
        output.WriteLine($"Destroy-time expansion inside the participant, {OrdinaryNotes} ordinary notes and a {Rows} row database stored: purge run {single:F1} ms, rolled-back runs min {rolledBack[0]:F1} ms, median {rolledBack[2]:F1} ms, max {rolledBack[^1]:F1} ms. Whole purge {purge.Elapsed.TotalMilliseconds:F0} ms.");
        output.WriteLine($"Checked: holder b hosts db-1 (InHostBody 1), {Rows} rows kept, {after.Count} stored notes, every other note row byte-identical.");
    }

    [DatabaseTimingFact]
    public async Task The_holder_search_when_the_host_loses_its_block_finds_the_holder_and_changes_nothing_else()
    {
        await using var kit = await SeedAsync();
        var timing = new TimingParticipant(kit.Notes.Participant!);
        kit.Notes.AttachParticipant(timing);
        var before = await SnapshotAsync(kit);
        var ver = (await kit.StoredNotesAsync())["a"].Ver;

        var commit = Stopwatch.StartNew();
        var result = await kit.Notes.CommitAsync("a", [], ver, Guid.NewGuid().ToString());
        commit.Stop();

        Assert.Equal(NoteCommitOutcome.Applied, result.Outcome);
        var after = await SnapshotAsync(kit);
        Assert.Equal("b", await kit.TextAsync("SELECT HostNoteId FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(1, await kit.ScalarAsync("SELECT InHostBody FROM Databases WHERE Id = 'db-1'"));
        Assert.Equal(Rows, await kit.ScalarAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Equal(before.Count, after.Count);
        foreach (var (key, value) in after)
        {
            if (key != "note_a")
                Assert.Equal(before[key], value);
        }

        var single = Assert.Single(timing.Written);
        output.WriteLine($"Save-time handover inside the participant, {OrdinaryNotes} ordinary notes and a {Rows} row database stored: {single:F1} ms. Whole commit {commit.Elapsed.TotalMilliseconds:F0} ms.");
        output.WriteLine($"Checked: holder b hosts db-1 (InHostBody 1), {Rows} rows kept, {after.Count} stored notes, only note_a changed.");
    }
}
