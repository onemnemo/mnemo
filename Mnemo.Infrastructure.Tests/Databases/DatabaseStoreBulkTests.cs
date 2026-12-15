using System.Diagnostics;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit.Abstractions;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabaseStoreBulkTests(ITestOutputHelper output)
{
    private const int Rows = 10_000;

    [Fact]
    public async Task A_flashcard_write_and_a_note_commit_during_a_ten_thousand_row_create_both_succeed()
    {
        await using var kit = new NoteStoreKit();
        await kit.Notes.PutAsync(NewNote("host", folderId: "f"));
        Assert.True((await kit.Databases.CreateAsync(NewDatabase("host", "db-1"), null, [])).IsSuccess);
        await using var flashcards = new FlashcardStore(new TestLogger(), kit.DatabasePath);
        await flashcards.InitializeAsync();
        var midway = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var issued = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        // The bulk create pauses at a tenth while it holds the gate and the write lock. It stays paused until both
        // writes have been issued.
        var progress = new SynchronousProgress(done =>
        {
            if (done != Rows / 10)
                return;
            midway.TrySetResult();
            Assert.True(issued.Task.Wait(TimeSpan.FromMinutes(1)), "The two writes were never issued.");
        });

        var started = Stopwatch.StartNew();
        var bulk = Task.Run(async () =>
        {
            var result = await kit.Databases.CreateRowsAsync("db-1", NewRows(Rows), null, progress: progress);
            return (Result: result, Elapsed: started.Elapsed);
        });
        await midway.Task.WaitAsync(TimeSpan.FromMinutes(2));

        var flashcardWrite = Task.Run(async () =>
        {
            await flashcards.WriteAsync(async (conn, tx, ct) =>
            {
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = "CREATE TABLE IF NOT EXISTS BulkProbe (X INTEGER); INSERT INTO BulkProbe (X) VALUES (1);";
                await cmd.ExecuteNonQueryAsync(ct);
            });
            return started.Elapsed;
        });
        var noteCommit = Task.Run(async () =>
        {
            var outcome = await kit.Notes.PutAsync(NewNote("late-note", "Written during the bulk create"));
            return (Outcome: outcome, Elapsed: started.Elapsed);
        });
        await Task.Delay(200);
        var stillWaiting = !flashcardWrite.IsCompleted && !noteCommit.IsCompleted;
        var releasedAt = started.Elapsed;
        issued.SetResult();

        var flashcardWaited = await flashcardWrite;
        var committed = await noteCommit;
        var created = await bulk;

        output.WriteLine($"10,000-row CreateRowsAsync: {created.Elapsed.TotalMilliseconds:F0} ms (gate and write lock held for the whole call)");
        output.WriteLine($"Flashcard write issued mid-bulk finished at {flashcardWaited.TotalMilliseconds:F0} ms");
        output.WriteLine($"Note commit issued mid-bulk finished at {committed.Elapsed.TotalMilliseconds:F0} ms");

        Assert.True(created.Result.IsSuccess, created.Result.ErrorMessage);
        Assert.Equal(Rows, created.Result.Value!.Count);
        Assert.True(stillWaiting, "A write finished while the bulk create held the lock.");
        Assert.True(flashcardWaited >= releasedAt, "The flashcard write finished before the bulk create let go of the lock.");
        Assert.True(committed.Elapsed >= releasedAt, "The note commit finished before the bulk create let go of the gate.");
        Assert.Equal(NoteCommitOutcome.Applied, committed.Outcome.Outcome);
        Assert.Equal("1", await kit.TextAsync("SELECT COUNT(*) FROM BulkProbe"));
        Assert.Equal(Rows.ToString(), await kit.TextAsync("SELECT COUNT(*) FROM DatabaseRows"));
        Assert.Contains("late-note", (await kit.IndexAsync()));
    }

    private sealed class SynchronousProgress(Action<int> report) : IProgress<int>
    {
        public void Report(int value) => report(value);
    }
}
