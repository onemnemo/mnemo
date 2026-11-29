using System;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Models;

namespace Mnemo.Core.Serialization;

/// <summary>Anything malformed reads as no crop because the five numbers only make sense together.</summary>
public static class ImageCropJson
{
    /// <summary>The Typst emitter divides by these and rounds values under 5e-7 to zero.</summary>
    public const double MinFraction = 1e-6;

    public static ImageCrop? Read(JsonElement crop)
    {
        if (crop.ValueKind != JsonValueKind.Object)
            return null;

        if (!TryReadFraction(crop, "x", out var x)
            || !TryReadFraction(crop, "y", out var y)
            || !TryReadFraction(crop, "w", out var w)
            || !TryReadFraction(crop, "h", out var h))
            return null;

        if (w < MinFraction || h < MinFraction)
            return null;

        if (!InlineSpanJson.TryGetPropertyCaseInsensitive(crop, "aspect", out var aspectEl)
            || aspectEl.ValueKind != JsonValueKind.Number
            || !aspectEl.TryGetDouble(out var aspect)
            || double.IsNaN(aspect)
            || double.IsInfinity(aspect)
            || aspect < MinFraction)
            return null;

        return new ImageCrop(x, y, w, h, aspect);
    }

    /// <summary>Property order must match the web serializer.</summary>
    public static void Write(Utf8JsonWriter writer, ImageCrop crop)
    {
        writer.WriteStartObject();
        writer.WriteNumber("x", crop.X);
        writer.WriteNumber("y", crop.Y);
        writer.WriteNumber("w", crop.W);
        writer.WriteNumber("h", crop.H);
        writer.WriteNumber("aspect", crop.Aspect);
        writer.WriteEndObject();
    }

    private static bool TryReadFraction(JsonElement crop, string propertyName, out double value)
    {
        value = 0;
        if (!InlineSpanJson.TryGetPropertyCaseInsensitive(crop, propertyName, out var el)
            || el.ValueKind != JsonValueKind.Number
            || !el.TryGetDouble(out var raw)
            || double.IsNaN(raw)
            || raw < 0
            || raw > 1)
            return false;

        value = raw;
        return true;
    }
}

public sealed class ImageCropJsonConverter : JsonConverter<ImageCrop>
{
    public override ImageCrop? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        using var document = JsonDocument.ParseValue(ref reader);
        return ImageCropJson.Read(document.RootElement);
    }

    public override void Write(Utf8JsonWriter writer, ImageCrop value, JsonSerializerOptions options) =>
        ImageCropJson.Write(writer, value);
}
