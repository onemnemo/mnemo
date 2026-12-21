using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// A cell to write. An option of a select, status or multi cell may be given by name instead of id.
/// <see cref="OptionNames"/> are resolved by case-insensitive name against the property's live options and the
/// options the same batch adds. Names of a multi cell come after its ids.
/// </summary>
public sealed record BatchCell(CellValue Cell, IReadOnlyList<string>? OptionNames = null);

/// <summary>
/// The change to one existing row. <see cref="Expect"/> maps a property id to the cell the caller believes is stored,
/// or null for none. <see cref="ExpectTitle"/> is the expected title. Both are compared before anything is written.
/// <see cref="HasExpectTitle"/> tells a missing guard from an expected empty title.
/// </summary>
public sealed record BatchWrite(
    string NoteId,
    IReadOnlyDictionary<string, BatchCell>? Set = null,
    IReadOnlyList<string>? Clear = null,
    string? Title = null,
    IReadOnlyDictionary<string, CellValue?>? Expect = null,
    bool HasExpectTitle = false,
    string? ExpectTitle = null);

/// <summary>One row a batch creates with its title and cells.</summary>
public sealed record BatchNewRow(string? Title = null, IReadOnlyDictionary<string, BatchCell>? Set = null, IReadOnlyList<string>? Clear = null);

/// <summary>
/// New rows placed right after <see cref="AfterRowId"/> or at the end. With <see cref="ViewId"/> the place is in that
/// view and the rows go to the end of the others.
/// </summary>
public sealed record BatchNewRows(string? AfterRowId, IReadOnlyList<BatchNewRow> Rows, string? ViewId = null);

/// <summary>An option to add to a select or multi property.</summary>
public sealed record BatchNewOption(string Name, string? Color);

/// <summary>
/// Many cell, title and row changes of one database in one transaction. A <see cref="Guarded"/> batch is an undo or a
/// redo. In it every stale case becomes a skip with a reason instead of a refusal.
/// </summary>
public sealed record DatabaseBatch(
    IReadOnlyList<BatchWrite> Writes,
    BatchNewRows? NewRows = null,
    IReadOnlyDictionary<string, IReadOnlyList<BatchNewOption>>? NewOptions = null,
    bool Guarded = false)
{
    /// <summary>The most options one batch adds, named in <c>NewOptions</c> or made from names in cells.</summary>
    public const int MaxMintedOptions = 1_000;
}

/// <summary>The value a cell or title held before a batch replaced it. <see cref="PropertyId"/> is <c>title</c> for a title.</summary>
public sealed record BatchPrevious(string NoteId, string PropertyId, CellValue? Value, string? Title);

/// <summary>
/// One item a batch skipped. <c>Reason</c> is <c>missing</c>, <c>held</c>, <c>readonly</c>, <c>changed</c>,
/// <c>deleted</c> or <c>option</c>.
/// </summary>
public sealed record BatchSkip(string NoteId, string PropertyId, string Reason);

/// <summary>
/// The result of a batch. <see cref="Rows"/> are the changed and created rows as stored. <see cref="Database"/> is
/// set when options were added.
/// </summary>
public sealed record DatabaseBatchResult(
    IReadOnlyList<DatabaseRow> Rows,
    IReadOnlyList<string> Created,
    IReadOnlyList<BatchPrevious> Previous,
    IReadOnlyList<BatchSkip> Skipped,
    DatabaseRecord? Database);
