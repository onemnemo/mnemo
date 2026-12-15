using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Steps take the clock from here so they never read the wall clock themselves.</summary>
internal sealed record FlashcardMigrationContext(
    SqliteConnection Connection,
    SqliteTransaction Transaction,
    TimeProvider Time,
    CancellationToken CancellationToken)
{
    public SqliteCommand CreateCommand()
    {
        var command = Connection.CreateCommand();
        command.Transaction = Transaction;
        return command;
    }
}

/// <remarks>Each step runs only below its version. It must be safe to rerun because the stamp and the work share one transaction.</remarks>
internal static class FlashcardStoreDataMigrations
{
    internal sealed record Step(int Version, Func<FlashcardMigrationContext, Task> ApplyAsync);

    public static readonly Step[] Steps =
    [
        new(6, FlashcardFactBackfill.ApplyAsync),
        new(9, FlashcardFactDeckHeal.ApplyAsync),
        new(11, FlashcardClozeWrapRepair.ApplyAsync),
        new(12, FlashcardLastStudiedBackfill.ApplyAsync),
        new(13, FlashcardOcclusionTypeSeed.ApplyAsync),
        new(15, FlashcardReviewUidBackfill.ApplyAsync),
    ];
}
