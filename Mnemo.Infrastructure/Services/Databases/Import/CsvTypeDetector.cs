using System.Globalization;
using System.Text.RegularExpressions;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Import;

/// <summary>
/// Picks a property type for a CSV column and reads its cells. A column becomes a number, a checkbox or
/// a date only when every value that is not empty reads as one without losing anything, so a value is
/// never changed by the import. Anything else is text.
/// </summary>
public static partial class CsvTypeDetector
{
    /// <summary>The most significant digits a double holds exactly.</summary>
    private const int MaxSignificantDigits = 15;

    public static string Detect(IEnumerable<string> values)
    {
        bool number = true, check = true, date = true, any = false;
        foreach (var raw in values)
        {
            var value = raw.Trim();
            if (value.Length == 0)
                continue;
            any = true;
            number = number && TryNumber(value, out _);
            check = check && TryCheck(value, out _);
            date = date && TryDate(value, out _);
            if (!number && !check && !date)
                return PropertyTypes.Text;
        }

        if (!any)
            return PropertyTypes.Text;
        if (number)
            return PropertyTypes.Number;
        if (check)
            return PropertyTypes.Check;
        return date ? PropertyTypes.Date : PropertyTypes.Text;
    }

    /// <summary>The cell for a value under a detected type, or null when the value is empty.</summary>
    public static CellValue? Cell(string type, string raw)
    {
        var value = type == PropertyTypes.Text ? raw : raw.Trim();
        if (value.Length == 0)
            return null;
        return type switch
        {
            PropertyTypes.Number when TryNumber(value, out var number) => new NumberCell(number),
            PropertyTypes.Check when TryCheck(value, out var check) => check ? new CheckCell(true) : null,
            PropertyTypes.Date when TryDate(value, out var date) => new DateCell(date),
            _ => new TextCell(ValueTags.Text, raw),
        };
    }

    /// <summary>
    /// A plain decimal: an optional minus, no leading zeros, an optional fraction, no exponent or
    /// grouping, and at most 15 significant digits so the number reads back as written.
    /// </summary>
    public static bool TryNumber(string value, out double number)
    {
        number = 0;
        if (!PlainNumber().IsMatch(value))
            return false;
        var digits = value.TrimStart('-').Replace(".", string.Empty, StringComparison.Ordinal).TrimStart('0');
        if (value.Contains('.', StringComparison.Ordinal))
            digits = digits.TrimEnd('0');
        if (digits.Length > MaxSignificantDigits)
            return false;
        return double.TryParse(value, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out number)
               && double.IsFinite(number);
    }

    public static bool TryCheck(string value, out bool check)
    {
        check = false;
        if (value.Equals("true", StringComparison.OrdinalIgnoreCase) || value.Equals("yes", StringComparison.OrdinalIgnoreCase))
        {
            check = true;
            return true;
        }

        return value.Equals("false", StringComparison.OrdinalIgnoreCase) || value.Equals("no", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// A day, <c>YYYY-MM-DD</c>, or a minute, <c>YYYY-MM-DDTHH:mm</c> with a space allowed for the T and
    /// <c>:00</c> seconds allowed. A range is two of the same form joined by a slash. An offset or other
    /// seconds would be lost, so they stay text.
    /// </summary>
    public static bool TryDate(string value, out DateValue date)
    {
        date = null!;
        var slash = value.IndexOf('/', StringComparison.Ordinal);
        var start = Wall(slash < 0 ? value : value[..slash]);
        var end = slash < 0 ? null : Wall(value[(slash + 1)..]);
        if (start is null || (slash >= 0 && end is null))
            return false;
        var candidate = new DateValue(start, end, null);
        if (!DateValueCodec.IsValid(candidate))
            return false;
        date = candidate;
        return true;
    }

    private static string? Wall(string text)
    {
        if (text.Length == 19 && text.EndsWith(":00", StringComparison.Ordinal))
            text = text[..16];
        if (text.Length == 16 && text[10] == ' ')
            text = string.Concat(text.AsSpan(0, 10), "T", text.AsSpan(11));
        return DateValueCodec.TryParseWall(text, out _) ? text : null;
    }

    [GeneratedRegex(@"^-?(0|[1-9][0-9]*)(\.[0-9]+)?$", RegexOptions.CultureInvariant)]
    private static partial Regex PlainNumber();
}
