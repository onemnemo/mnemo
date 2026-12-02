using System.Buffers;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>Shared reading and writing helpers for the database codecs.</summary>
internal static class DatabaseJson
{
    private static readonly JsonWriterOptions WriterOptions = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static readonly JsonDocumentOptions ReaderOptions = new() { MaxDepth = 64 };

    public static JsonElement Parse(string text)
    {
        using var document = JsonDocument.Parse(text, ReaderOptions);
        return document.RootElement.Clone();
    }

    /// <summary>Writes one compact JSON value and returns its text.</summary>
    public static string Write(Action<Utf8JsonWriter> write)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer, WriterOptions))
            write(writer);
        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    /// <summary>
    /// The keys of <paramref name="element"/> a codec did not read, cloned off the document so they
    /// outlive it. A read-only wrapper keeps a record copied with <c>with</c> from sharing a mutable
    /// dictionary with the original.
    /// </summary>
    public static IReadOnlyDictionary<string, JsonElement>? FreezeExtra(Dictionary<string, JsonElement>? extra) =>
        extra is { Count: > 0 } ? new ReadOnlyDictionary<string, JsonElement>(extra) : null;

    public static void WriteExtra(Utf8JsonWriter writer, IReadOnlyDictionary<string, JsonElement>? extra)
    {
        if (extra is null)
            return;
        foreach (var (key, value) in extra)
        {
            writer.WritePropertyName(key);
            value.WriteTo(writer);
        }
    }

    public static bool TryString(JsonElement element, out string value)
    {
        if (element.ValueKind == JsonValueKind.String)
        {
            value = element.GetString()!;
            return true;
        }

        value = string.Empty;
        return false;
    }

    public static bool TryBool(JsonElement element, out bool value)
    {
        value = element.ValueKind == JsonValueKind.True;
        return element.ValueKind is JsonValueKind.True or JsonValueKind.False;
    }

    public static bool TryInt(JsonElement element, out int value)
    {
        value = 0;
        return element.ValueKind == JsonValueKind.Number && element.TryGetInt32(out value);
    }

    /// <summary>A finite double, or false for anything else, including a number too large for a double.</summary>
    public static bool TryFinite(JsonElement element, out double value)
    {
        value = 0;
        return element.ValueKind == JsonValueKind.Number && element.TryGetDouble(out value) && double.IsFinite(value);
    }

    /// <summary>
    /// The text a finite number is stored as: shortest digits that read back to the same double,
    /// written the way JavaScript <c>Number.prototype.toString</c> writes them, and negative zero is zero.
    /// </summary>
    public static string FormatNumber(double value)
    {
        if (!double.IsFinite(value))
            throw new ArgumentOutOfRangeException(nameof(value), "Only a finite number can be stored.");
        if (value == 0)
            return "0";

        var text = Math.Abs(value).ToString("R", CultureInfo.InvariantCulture);
        var exponent = 0;
        var at = text.IndexOf('E');
        if (at >= 0)
        {
            exponent = int.Parse(text.AsSpan(at + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
            text = text[..at];
        }

        var dot = text.IndexOf('.');
        var intLength = dot >= 0 ? dot : text.Length;
        var digits = dot >= 0 ? text.Remove(dot, 1) : text;
        var point = intLength + exponent;

        var lead = 0;
        while (lead < digits.Length - 1 && digits[lead] == '0')
            lead++;
        digits = digits[lead..];
        point -= lead;
        digits = digits.TrimEnd('0');

        var k = digits.Length;
        var sb = new StringBuilder();
        if (value < 0)
            sb.Append('-');

        if (k <= point && point <= 21)
        {
            sb.Append(digits).Append('0', point - k);
        }
        else if (0 < point && point <= 21)
        {
            sb.Append(digits, 0, point).Append('.').Append(digits, point, k - point);
        }
        else if (-6 < point && point <= 0)
        {
            sb.Append("0.").Append('0', -point).Append(digits);
        }
        else
        {
            var e = point - 1;
            sb.Append(digits[0]);
            if (k > 1)
                sb.Append('.').Append(digits, 1, k - 1);
            sb.Append('e');
            if (e > 0)
                sb.Append('+');
            sb.Append(e.ToString(CultureInfo.InvariantCulture));
        }

        return sb.ToString();
    }
}
