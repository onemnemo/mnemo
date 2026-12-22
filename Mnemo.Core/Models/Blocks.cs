using System.Collections.Generic;
using System.Text.Json.Serialization;
using Mnemo.Core.Formatting;
using Mnemo.Core.Serialization;

namespace Mnemo.Core.Models;

public enum BlockType
{
    Text,
    Heading1,
    Heading2,
    Heading3,
    Heading4,
    BulletList,
    NumberedList,
    Checklist,
    Quote,
    Code,
    Divider,
    Image,
    ColumnGroup,
    TwoColumn,
    Equation,
    Page,
    Sketch,
    Callout,
    // Append new members and never insert. Types are read by ordinal.
    Table,
    TableRow,
    TableCell,
    Database
}

[JsonConverter(typeof(BlockJsonConverter))]
public class Block
{
    private BlockType _type;
    private BlockPayload _payload = new EmptyPayload();

    /// <summary>The block that shows a database in the page that holds it.</summary>
    public static Block ForDatabase(string databaseId) => new()
    {
        Type = BlockType.Database,
        Payload = new DatabasePayload(databaseId),
        Spans = [InlineSpan.Plain(string.Empty)],
    };

    public string Id { get; set; } = Guid.NewGuid().ToString();

    /// <summary>Empty until the note assigns one. A new block has no scope yet.</summary>
    public string Sid { get; set; } = string.Empty;

    public BlockType Type
    {
        get => _type;
        set
        {
            _type = value;
            // Otherwise the next write restores the unknown token.
            UnknownType = null;
        }
    }

    public List<InlineSpan> Spans { get; set; } = new();

    /// <summary>Use Meta only for extensions.</summary>
    public BlockPayload Payload
    {
        get => _payload;
        set
        {
            _payload = value;
            UnknownPayloadJson = null;
        }
    }

    /// <summary>The block renders as text. Its token is written back on save.</summary>
    public string? UnknownType { get; set; }

    public string? UnknownPayloadJson { get; set; }

    public Dictionary<string, object> Meta { get; set; } = new();
    public int Order { get; set; }
    public List<Block>? Children { get; set; }

    /// <summary>Equations appear as their LaTeX source.</summary>
    [JsonIgnore]
    public string Content => InlineSpanText.FlattenDisplay(Spans);

    public void EnsureSpans()
    {
        if (Spans is not { Count: > 0 })
            Spans = new List<InlineSpan> { InlineSpan.Plain(string.Empty) };
        Spans = InlineSpanFormatApplier.Normalize(Spans);
    }
}
