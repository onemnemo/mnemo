using System.Globalization;
using System.Text.RegularExpressions;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Import;

/// <summary>
/// Picks a property type for a CSV column and reads its cells. A column only becomes a number, a checkbox or a date
/// when every non-empty value reads as one without loss. The import then never changes a value. Anything else is
/// text.
/// </summary>
public static partial class CsvTypeDetector
{
    /// <summary>The most significant digits a double holds exactly.</summary>
    private const int MaxSignificantDigits = 15;

    public static string Detect(IEnumerable<string> values)
    {
        var column = new Column();
        foreach (var raw in values)
            column.Add(raw);
        return column.Type;
    }

    internal sealed class Column
    {
        private bool _number = true;
        private bool _check = true;
        private bool _date = true;
        private bool _any;

        public void Add(string raw)
        {
            if (!_number && !_check && !_date)
                return;
            var value = raw.Trim();
            if (value.Length == 0)
                return;
            _any = true;
            _number = _number && TryNumber(value, out _);
            _check = _check && TryCheck(value, out _);
            _date = _date && TryDate(value, out _);
        }

        public string Type => !_any ? PropertyTypes.Text
            : _number ? PropertyTypes.Number
            : _check ? PropertyTypes.Check
            : _date ? PropertyTypes.Date : PropertyTypes.Text;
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
    /// A plain decimal. An optional minus and an optional fraction. No leading zeros, exponent or grouping. At most
    /// 15 significant digits so the number reads back as written.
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
    /// A day as <c>YYYY-MM-DD</c> or a minute as <c>YYYY-MM-DDTHH:mm</c>. A space may replace the T and <c>:00</c>
    /// seconds are allowed. A range is two of the same form joined by a slash. Values with an offset or other seconds
    /// stay text because that part would be lost.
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
