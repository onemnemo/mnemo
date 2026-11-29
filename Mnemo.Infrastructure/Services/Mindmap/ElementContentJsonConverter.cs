using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Mindmap;

namespace Mnemo.Infrastructure.Services.Mindmap;

/// <summary>
/// An unknown discriminator reads as <see cref="PlaceholderContent"/> with its raw JSON. A stored <c>math</c> row reads as text.
/// </summary>
public sealed class ElementContentJsonConverter : JsonConverter<IElementContent>
{
    private const string TypeProperty = "$type";

    // Discriminator strings bind to CLR types here. PlaceholderContent is absent on purpose.
    // It is the fallback for anything not in this table.
    private static readonly IReadOnlyDictionary<string, Type> ByDiscriminator = new Dictionary<string, Type>(StringComparer.Ordinal)
    {
        [ElementContentDiscriminators.Text] = typeof(TextContent),
        [ElementContentDiscriminators.Image] = typeof(ImageContent),
        [ElementContentDiscriminators.Link] = typeof(LinkContent),
        [ElementContentDiscriminators.Flashcard] = typeof(FlashcardContent),
        [ElementContentDiscriminators.Note] = typeof(NoteContent),
        [ElementContentDiscriminators.Task] = typeof(TaskContent),
        [ElementContentDiscriminators.Code] = typeof(CodeContent),
        [ElementContentDiscriminators.Math] = typeof(MathContent),
        [ElementContentDiscriminators.Shape] = typeof(ShapeContent),
        [ElementContentDiscriminators.FreeText] = typeof(FreeTextContent),
        [ElementContentDiscriminators.CanvasImage] = typeof(CanvasImageContent),
        [ElementContentDiscriminators.Frame] = typeof(FrameContent),
    };

    public override IElementContent Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        using var doc = JsonDocument.ParseValue(ref reader);
        var root = doc.RootElement;

        if (root.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty(TypeProperty, out var typeProp) ||
            typeProp.ValueKind != JsonValueKind.String)
        {
            throw new JsonException($"Element content is missing a string \"{TypeProperty}\" discriminator.");
        }

        var discriminator = typeProp.GetString()!;
        if (ByDiscriminator.TryGetValue(discriminator, out var clrType))
        {
            var payload = (IElementContent?)JsonSerializer.Deserialize(root.GetRawText(), clrType, options);
            return payload switch
            {
                MathContent math => AsEquationNode(math),
                not null => payload,
                null => throw new JsonException($"Element content \"{discriminator}\" deserialized to null."),
            };
        }

        // An unknown discriminator is kept verbatim. Clone() detaches the element from the disposed document.
        return new PlaceholderContent { OriginalType = discriminator, Raw = root.Clone() };
    }

    /// <summary>
    /// It holds its LaTeX as one equation run and as plain text because the source is what search and export read.
    /// </summary>
    private static TextContent AsEquationNode(MathContent math) => new()
    {
        Text = math.Latex,
        Runs = new InlineSpan[] { new EquationSpan(math.Latex) },
    };

    public override void Write(Utf8JsonWriter writer, IElementContent value, JsonSerializerOptions options)
    {
        if (value is PlaceholderContent placeholder)
        {
            // Re-emit the captured JSON unchanged (it already has its original $type).
            placeholder.Raw.WriteTo(writer);
            return;
        }

        writer.WriteStartObject();
        writer.WriteString(TypeProperty, value.TypeDiscriminator);

        // The discriminator is already written as $type so its projection is skipped.
        // Serializing value.GetType() (concrete) does not re-enter this converter because it only handles the IElementContent-typed slot.
        using var payload = JsonSerializer.SerializeToDocument(value, value.GetType(), options);
        foreach (var property in payload.RootElement.EnumerateObject())
        {
            if (property.NameEquals(TypeProperty) ||
                property.NameEquals("typeDiscriminator") ||
                property.NameEquals("TypeDiscriminator"))
            {
                continue;
            }

            property.WriteTo(writer);
        }

        writer.WriteEndObject();
    }
}
