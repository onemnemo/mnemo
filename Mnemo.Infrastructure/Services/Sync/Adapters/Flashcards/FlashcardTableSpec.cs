using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>What a remote delete does to a row of the kind.</summary>
internal enum FlashcardDeleteRule
{
    /// <summary>The row goes to the local trash, like a delete made here.</summary>
    Trash,

    /// <summary>The row is removed unless <see cref="FlashcardTableSpec.KeepWhen"/> holds, in which case it stays.</summary>
    Remove,

    /// <summary>The row stays. A delete only means the other device stopped seeing it.</summary>
    Ignore,
}

/// <summary>A column naming a row that must be there before this row can be written.</summary>
/// <param name="Parent">The parent's table, or null for a row of the same table such as a parent folder.</param>
internal sealed record FlashcardParentRef(string Column, FlashcardTableSpec? Parent, bool Required);

/// <summary>What the shared row adapter needs to know about one flashcard table.</summary>
internal sealed class FlashcardTableSpec
{
    public required string Kind { get; init; }

    public required int Tier { get; init; }

    public required string Table { get; init; }

    public string IdColumn { get; init; } = "Id";

    /// <summary>The body property that repeats the id, or null when the id is only the entity id.</summary>
    public string? IdProperty { get; init; } = "id";

    /// <summary>Every synced column except the id column.</summary>
    public required IReadOnlyList<SyncColumn> Columns { get; init; }

    /// <summary>Columns that describe this device only and are never read into a body or written from one.</summary>
    public IReadOnlyList<string> LocalOnly { get; init; } = Array.Empty<string>();

    public IReadOnlyList<FlashcardParentRef> Parents { get; init; } = Array.Empty<FlashcardParentRef>();

    /// <summary>Columns a unique index covers together, so one slot holds one row whatever the trash does.</summary>
    public IReadOnlyList<string> UniqueTogether { get; init; } = Array.Empty<string>();

    /// <summary>SQL predicate over the given table alias that holds for a row the user can see.</summary>
    public required Func<string, string> Live { get; init; }

    public required FlashcardDeleteRule Delete { get; init; }

    /// <summary>The trash kind a remote delete files the row under, for <see cref="FlashcardDeleteRule.Trash"/>.</summary>
    public string? TrashKind { get; init; }

    /// <summary>SQL condition over <c>$id</c> that keeps the row on a remote delete, for <see cref="FlashcardDeleteRule.Remove"/>.</summary>
    public string? KeepWhen { get; init; }

    /// <summary>False when rows only ever disappear as a side effect of something else.</summary>
    public bool DirectDeletes { get; init; } = true;

    /// <summary>A merge other than field by field, or null for the field merge.</summary>
    public Func<SyncMergeInput, string>? Merge { get; init; }
}
