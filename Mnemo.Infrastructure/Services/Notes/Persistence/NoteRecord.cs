using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>A stored note. BlockRows is set when its blocks are in their own rows. Blocks is then null until they are read.</summary>
internal sealed record StoredNote(Note Note, int? BlockRows);

/// <summary>
/// The JSON stored under the key of a note. A note with block rows has an object in place of the block array. A
/// version that does not know the rows then fails to open the note. With an empty array it would show a note with no
/// text.
/// </summary>
internal static class NoteRecord
{
    private const string RowsProperty = "Rows";

    private static readonly JsonSerializerOptions Options = new() { Converters = { new BlocksConverter() } };

    public static StoredNote? Parse(byte[] json)
    {
        var note = JsonSerializer.Deserialize<Note>(json, Options);
        if (note is null)
            return null;
        if (note.Blocks is not RowsMarker marker)
            return new StoredNote(note, null);

        note.Blocks = null;
        return new StoredNote(note, marker.Rows);
    }

    public static byte[] ToBytes(StoredNote stored)
    {
        // The default options write the block list in small pieces. A converter would hold all of it in one rented buffer.
        if (stored.BlockRows is not { } rows)
            return StorageJson.ToBytes(stored.Note);

        var blocks = stored.Note.Blocks;
        stored.Note.Blocks = new RowsMarker(rows);
        try
        {
            return JsonSerializer.SerializeToUtf8Bytes(stored.Note, Options);
        }
        finally
        {
            stored.Note.Blocks = blocks;
        }
    }

    /// <summary>Reads the object in place of the blocks of a note with block rows.</summary>
    internal static int ReadRowCount(ref Utf8JsonReader reader)
    {
        using var marker = JsonDocument.ParseValue(ref reader);
        return marker.RootElement.TryGetProperty(RowsProperty, out var rows) && rows.TryGetInt32(out var count) && count >= 0
            ? count
            : throw new JsonException("The note says its blocks are in rows but not how many.");
    }

    private sealed class RowsMarker(int rows) : List<Block>
    {
        public int Rows { get; } = rows;
    }

    private sealed class BlocksConverter : JsonConverter<List<Block>>
    {
        public override List<Block> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType == JsonTokenType.StartObject)
                return new RowsMarker(ReadRowCount(ref reader));

            if (reader.TokenType != JsonTokenType.StartArray)
                throw new JsonException("The blocks of a note are neither a list nor rows.");

            var blocks = new List<Block>();
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
                blocks.Add(JsonSerializer.Deserialize<Block>(ref reader, options)!);
            return blocks;
        }

        public override void Write(Utf8JsonWriter writer, List<Block> value, JsonSerializerOptions options)
        {
            if (value is not RowsMarker marker)
                throw new InvalidOperationException("Only a note with block rows is written here.");

            writer.WriteStartObject();
            writer.WriteNumber(RowsProperty, marker.Rows);
            writer.WriteEndObject();
        }
    }
}
