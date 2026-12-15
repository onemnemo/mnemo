using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// One stored cell, <c>{"t": tag, "v": value}</c>. A cell this version cannot read as its tag says is a
/// <see cref="RawCell"/>, kept exactly as it was found and written back unchanged.
/// </summary>
public abstract record CellValue
{
    /// <summary>Keys beside <c>t</c> and <c>v</c> this version does not know, written back unchanged.</summary>
    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }

    /// <summary>
    /// True for a value that holds nothing such as an empty string, an empty list or an unchecked box. This version
    /// never writes one but reads one it finds and writes it back as read.
    /// </summary>
    public virtual bool IsEmpty => false;
}

/// <summary>A <c>text</c>, <c>url</c>, <c>email</c> or <c>phone</c> cell.</summary>
public sealed record TextCell(string Tag, string Value) : CellValue
{
    public override bool IsEmpty => Value.Length == 0;
}

/// <summary>A finite number. Written in the canonical form of <see cref="CellValueCodec"/>.</summary>
public sealed record NumberCell(double Value) : CellValue;

/// <summary>A <c>select</c> or <c>status</c> cell holding one option id.</summary>
public sealed record OptionCell(string Tag, string OptionId) : CellValue
{
    public override bool IsEmpty => OptionId.Length == 0;
}

/// <summary>A <c>multi</c> cell. Holds option ids without repeats in the order they were chosen.</summary>
public sealed record MultiCell(IReadOnlyList<string> OptionIds) : CellValue
{
    public override bool IsEmpty => OptionIds.Count == 0;
}

/// <summary>A <c>date</c> cell holding a date or a date range.</summary>
public sealed record DateCell(DateValue Value) : CellValue;

/// <summary>A <c>check</c> cell. Only <c>true</c> is stored. An unchecked box is an absent key.</summary>
public sealed record CheckCell(bool Value) : CellValue
{
    public override bool IsEmpty => !Value;
}

/// <summary>A <c>ref</c> cell, reserved for links to other notes. This version reads it and never writes one.</summary>
public sealed record RefCell(IReadOnlyList<string> NoteIds) : CellValue
{
    public override bool IsEmpty => NoteIds.Count == 0;
}

/// <summary>A cell with an unknown tag or a value that breaks its tag's rule. Read only.</summary>
public sealed record RawCell(JsonElement Json) : CellValue;
