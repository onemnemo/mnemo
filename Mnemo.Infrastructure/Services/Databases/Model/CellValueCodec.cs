using System.Collections.ObjectModel;
using System.Text.Json;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// Reads and writes cells and the <c>ValuesJson</c> object that holds them, keyed by property id.
/// </summary>
/// <remarks>
/// Numbers are re-encoded on write: negative zero is <c>0</c>, an exponent is lowercase with a plus
/// sign when positive (<c>1e+21</c>), and the digits are the shortest that read back to the same double.
/// The web codec writes the same text.
/// </remarks>
public static class CellValueCodec
{
    /// <summary>
    /// Reads one cell. Anything that is not a well-formed cell of a known tag comes back as a
    /// <see cref="RawCell"/> holding the original element: an unknown tag, a missing or mistyped key,
    /// a value that breaks its tag's rule (a number too large for a double, a repeated option id, an
    /// invalid date).
    /// </summary>
    public static CellValue Decode(JsonElement element)
    {
        var raw = new RawCell(element.Clone());
        if (element.ValueKind != JsonValueKind.Object)
            return raw;

        string? tag = null;
        JsonElement? value = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var property in element.EnumerateObject())
        {
            switch (property.Name)
            {
                case "t":
                    if (!DatabaseJson.TryString(property.Value, out var t))
                        return raw;
                    tag = t;
                    break;
                case "v":
                    value = property.Value;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[property.Name] = property.Value.Clone();
                    break;
            }
        }

        if (tag is null || value is not { } v || !TryDecodeValue(tag, v, out var cell))
            return raw;

        return cell with { Extra = DatabaseJson.FreezeExtra(extra) };
    }

    /// <summary>
    /// A cell as stores compare it: its encoded text without anything a newer build kept beside <c>t</c>
    /// and <c>v</c>, and null for no cell or an empty one, which is stored as no cell.
    /// </summary>
    public static string? Normalize(CellValue? cell) =>
        cell is null || cell.IsEmpty ? null : Encode(cell with { Extra = null });

    private static bool TryDecodeValue(string tag, JsonElement v, out CellValue cell)
    {
        cell = null!;
        switch (tag)
        {
            case ValueTags.Text or ValueTags.Url or ValueTags.Email or ValueTags.Phone:
                if (!DatabaseJson.TryString(v, out var text))
                    return false;
                cell = new TextCell(tag, text);
                return true;
            case ValueTags.Number:
                if (!DatabaseJson.TryFinite(v, out var number))
                    return false;
                cell = new NumberCell(number);
                return true;
            case ValueTags.Select or ValueTags.Status:
                if (!DatabaseJson.TryString(v, out var option))
                    return false;
                cell = new OptionCell(tag, option);
                return true;
            case ValueTags.Multi:
                if (!TryStrings(v, distinct: true, out var options))
                    return false;
                cell = new MultiCell(options);
                return true;
            case ValueTags.Date:
                if (!DateValueCodec.TryDecode(v, out var date))
                    return false;
                cell = new DateCell(date);
                return true;
            case ValueTags.Check:
                if (!DatabaseJson.TryBool(v, out var check))
                    return false;
                cell = new CheckCell(check);
                return true;
            case ValueTags.Ref:
                if (!TryStrings(v, distinct: false, out var notes))
                    return false;
                cell = new RefCell(notes);
                return true;
            default:
                return false;
        }
    }

    private static bool TryStrings(JsonElement v, bool distinct, out IReadOnlyList<string> values)
    {
        values = [];
        if (v.ValueKind != JsonValueKind.Array)
            return false;

        var list = new List<string>(v.GetArrayLength());
        var seen = distinct ? new HashSet<string>(StringComparer.Ordinal) : null;
        foreach (var item in v.EnumerateArray())
        {
            if (!DatabaseJson.TryString(item, out var s) || (seen is not null && !seen.Add(s)))
                return false;
            list.Add(s);
        }

        values = list;
        return true;
    }

    /// <summary>Writes one cell. A <see cref="RawCell"/> is written exactly as it was read.</summary>
    public static void Write(Utf8JsonWriter writer, CellValue cell)
    {
        if (cell is RawCell raw)
        {
            raw.Json.WriteTo(writer);
            return;
        }

        writer.WriteStartObject();
        writer.WriteString("t", TagOf(cell) ?? throw new ArgumentException($"Unknown cell type {cell.GetType().Name}.", nameof(cell)));
        writer.WritePropertyName("v");
        switch (cell)
        {
            case TextCell text:
                writer.WriteStringValue(text.Value);
                break;
            case NumberCell number:
                writer.WriteRawValue(DatabaseJson.FormatNumber(number.Value));
                break;
            case OptionCell option:
                writer.WriteStringValue(option.OptionId);
                break;
            case MultiCell multi:
                WriteStrings(writer, multi.OptionIds);
                break;
            case DateCell date:
                DateValueCodec.Write(writer, date.Value);
                break;
            case CheckCell check:
                writer.WriteBooleanValue(check.Value);
                break;
            case RefCell refs:
                WriteStrings(writer, refs.NoteIds);
                break;
            default:
                throw new ArgumentException($"Unknown cell type {cell.GetType().Name}.", nameof(cell));
        }

        DatabaseJson.WriteExtra(writer, cell.Extra);
        writer.WriteEndObject();
    }

    private static void WriteStrings(Utf8JsonWriter writer, IReadOnlyList<string> values)
    {
        writer.WriteStartArray();
        foreach (var value in values)
            writer.WriteStringValue(value);
        writer.WriteEndArray();
    }

    /// <summary>The value tag a cell is stored under. Null for a <see cref="RawCell"/>.</summary>
    public static string? TagOf(CellValue cell) => cell switch
    {
        TextCell text => text.Tag,
        NumberCell => ValueTags.Number,
        OptionCell option => option.Tag,
        MultiCell => ValueTags.Multi,
        DateCell => ValueTags.Date,
        CheckCell => ValueTags.Check,
        RefCell => ValueTags.Ref,
        _ => null,
    };

    /// <summary>The compact JSON text of one cell.</summary>
    public static string Encode(CellValue cell) => DatabaseJson.Write(writer => Write(writer, cell));

    /// <summary>Decodes a cell from its JSON text. Throws <see cref="JsonException"/> when the text is not JSON.</summary>
    public static CellValue Decode(string json) => Decode(DatabaseJson.Parse(json));

    /// <summary>
    /// Reads a <c>ValuesJson</c> object. Null or empty text is no values. Each entry decodes on its
    /// own, so one unreadable cell is a <see cref="RawCell"/> and never loses the others. Throws
    /// <see cref="JsonException"/> when the text is not a JSON object.
    /// </summary>
    public static IReadOnlyDictionary<string, CellValue> DecodeValues(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return ReadOnlyDictionary<string, CellValue>.Empty;

        var root = DatabaseJson.Parse(json);
        if (root.ValueKind != JsonValueKind.Object)
            throw new JsonException("Row values are not a JSON object.");

        var values = new Dictionary<string, CellValue>(StringComparer.Ordinal);
        foreach (var property in root.EnumerateObject())
            values[property.Name] = Decode(property.Value);
        return new ReadOnlyDictionary<string, CellValue>(values);
    }

    /// <summary>Writes a values object with its keys in ordinal order, so equal values give equal text.</summary>
    public static string EncodeValues(IReadOnlyDictionary<string, CellValue> values) =>
        DatabaseJson.Write(writer =>
        {
            writer.WriteStartObject();
            foreach (var key in values.Keys.Order(StringComparer.Ordinal))
            {
                writer.WritePropertyName(key);
                Write(writer, values[key]);
            }

            writer.WriteEndObject();
        });
}
