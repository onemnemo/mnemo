using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// A stored note without its blocks, for reads over the whole library. The property names are those of
/// <see cref="Note"/>, and so are the values of properties an older build never wrote.
/// </summary>
internal sealed class NoteHead
{
    public string? NoteId { get; set; }

    public string? Sid { get; set; }

    public long Ver { get; set; }

    public string? Title { get; set; }

    public string? FolderId { get; set; }

    public string? ParentNoteId { get; set; }

    public int Order { get; set; }

    public string? Content { get; set; }

    public BodyHead? Blocks { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public DateTime ModifiedAt { get; set; } = DateTime.UtcNow;

    public bool IsFavorite { get; set; }

    public string? Emoji { get; set; }

    public string? Cover { get; set; }

    public string? CoverCrop { get; set; }

    public List<string>? Tags { get; set; }

    /// <summary>Null when the stored value is null. Throws <see cref="JsonException"/> when it is not a note.</summary>
    public static NoteHead? Parse(ReadOnlySpan<byte> json) => JsonSerializer.Deserialize<NoteHead>(json);

    /// <param name="onlyRow">The one block of a note that has one block row, or null when it is missing.</param>
    public NoteSummary ToSummary(Block? onlyRow) => new(
        NoteId ?? string.Empty,
        Sid ?? string.Empty,
        Ver,
        Title ?? string.Empty,
        FolderId,
        ParentNoteId,
        Order,
        IsFavorite,
        CreatedAt,
        ModifiedAt,
        Emoji,
        Cover,
        CoverCrop,
        Tags ?? [],
        IsEmpty(onlyRow));

    // A damaged note whose one row is missing is not empty, so it is not hidden as a blank page.
    private bool IsEmpty(Block? onlyRow) => Blocks switch
    {
        null or { Count: 0 } => NoteSummary.IsEmptyBody(Content, null),
        { Count: 1 } body => (body.InRows ? onlyRow : body.Only) is { } only && NoteSummary.IsEmptyBody(null, [only]),
        _ => false,
    };

    /// <summary>How many top-level blocks a note has.</summary>
    /// <param name="InRows">Whether the blocks have rows of their own.</param>
    /// <param name="Only">The block of a note stored as one value with one block.</param>
    [JsonConverter(typeof(Converter))]
    internal sealed record BodyHead(int Count, bool InRows, Block? Only)
    {
        private sealed class Converter : JsonConverter<BodyHead>
        {
            public override BodyHead Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
            {
                if (reader.TokenType == JsonTokenType.StartObject)
                    return new BodyHead(NoteRecord.ReadRowCount(ref reader), true, null);
                if (reader.TokenType != JsonTokenType.StartArray)
                    throw new JsonException("The blocks of a note are neither a list nor rows.");

                var count = 0;
                var first = default(Utf8JsonReader);
                while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
                {
                    if (count++ == 0)
                        first = reader;
                    reader.Skip();
                }

                return new BodyHead(count, false, count == 1 ? JsonSerializer.Deserialize<Block>(ref first, options) : null);
            }

            public override void Write(Utf8JsonWriter writer, BodyHead value, JsonSerializerOptions options) =>
                throw new NotSupportedException("A note is never written from its head.");
        }
    }
}
