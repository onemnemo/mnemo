namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>Why a store write was refused. Callers map the kind, never the message text.</summary>
public enum DatabaseFailureKind
{
    /// <summary>No database has the id.</summary>
    DatabaseMissing,

    /// <summary>The database's host note is not stored or the trash holds it.</summary>
    HostUnavailable,

    /// <summary>The parent a new host note was to go under is not stored or the trash holds it.</summary>
    ParentUnavailable,

    /// <summary>A database with the id to create already exists.</summary>
    IdTaken,

    /// <summary>A note that was to become a row already has a row.</summary>
    RowTaken,

    /// <summary>The row to move is not in the database.</summary>
    RowMissing,

    /// <summary>The view to place a row in is not in the database, or this build cannot read it.</summary>
    ViewMissing,

    /// <summary>The row no longer has the place in the view that the caller expected.</summary>
    RowMoved,

    /// <summary>A neighbour row is not in the database.</summary>
    NeighbourNotInDatabase,

    /// <summary>The row to come after does not sort before the row to come before, or a row was placed next to itself.</summary>
    NeighboursOutOfOrder,

    /// <summary>A batch named something the database cannot take: a property, an option, a cell kind or a cell this build does not write. <see cref="DatabaseFailure.Code"/> says which.</summary>
    BatchInvalid,

    /// <summary>The notes could not be created, or another refusal with no kind of its own.</summary>
    Other,
}

/// <summary>A refused store write: the kind to branch on and an English message for logs.</summary>
public sealed record DatabaseFailure(DatabaseFailureKind Kind, string Message)
{
    /// <summary>The stable error code a refusal that needs one carries, or null.</summary>
    public string? Code { get; init; }
}

/// <summary>The outcome of a store write that can be refused with a <see cref="DatabaseFailure"/>.</summary>
public sealed class DatabaseResult<T>
{
    private DatabaseResult(T? value, DatabaseFailure? failure)
    {
        Value = value;
        Failure = failure;
    }

    /// <summary>True when the write was applied.</summary>
    public bool IsSuccess => Failure is null;

    /// <summary>What the write made. Default when it was refused.</summary>
    public T? Value { get; }

    /// <summary>Why the write was refused, or null when it was applied.</summary>
    public DatabaseFailure? Failure { get; }

    /// <summary>The refusal's message, or null when the write was applied.</summary>
    public string? ErrorMessage => Failure?.Message;

    /// <summary>A write that was applied.</summary>
    public static DatabaseResult<T> Success(T value) => new(value, null);

    /// <summary>A write that was refused.</summary>
    public static DatabaseResult<T> Fail(DatabaseFailureKind kind, string message) => new(default, new DatabaseFailure(kind, message));

    /// <summary>A write that was refused with a stable code.</summary>
    public static DatabaseResult<T> Fail(DatabaseFailureKind kind, string message, string code) => new(default, new DatabaseFailure(kind, message) { Code = code });
}
