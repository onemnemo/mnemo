using System.Globalization;
using System.Text.RegularExpressions;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// How a stored cell reads under a property type. A type change only changes the property's <c>type</c>. The cells
/// and options of the earlier type stay. Readers such as an export use this to show them. The web <c>convert</c>
/// follows the same table and both read <c>value-vectors.json</c>.
/// </summary>
public static partial class CellConversion
{
    [GeneratedRegex(@"^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?\z")]
    private static partial Regex NumberText();

    /// <summary>
    /// The cell as it reads under <paramref name="toType"/>. That is the cell itself when it already has the type's
    /// tag, a converted copy when the table allows it and null when it reads as empty. <paramref name="options"/> is
    /// the property's option list. A deleted or unreadable option never matches.
    /// </summary>
    public static CellValue? Convert(CellValue cell, string toType, IReadOnlyList<Element<SelectOption>>? options)
    {
        var target = PropertyTypes.ValueTagOf(toType);
        var from = TagOf(cell);
        if (target is null || from is null)
            return null;
        if (from == target)
            return cell;

        var live = LiveOptions(options);
        return target switch
        {
            ValueTags.Text or ValueTags.Url or ValueTags.Email or ValueTags.Phone => ToText(cell, target, live),
            ValueTags.Number => ToNumber(cell, live),
            ValueTags.Select or ValueTags.Status => ToOption(cell, target, live),
            ValueTags.Multi => ToMulti(cell, live),
            ValueTags.Date => ToDate(cell, live),
            _ => null,
        };
    }

    private static string? TagOf(CellValue cell) => cell switch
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

    private static List<SelectOption> LiveOptions(IReadOnlyList<Element<SelectOption>>? options) =>
        (options ?? []).Select(e => e.Item).OfType<SelectOption>().Where(o => o.Deleted != true).ToList();

    private static string? IdNamed(List<SelectOption> live, string text)
    {
        var name = TrimAscii(text);
        return name.Length == 0 ? null : live.FirstOrDefault(o => o.Name == name)?.Id;
    }

    private static string? NameOf(List<SelectOption> live, string id)
    {
        var name = live.FirstOrDefault(o => o.Id == id)?.Name;
        return string.IsNullOrEmpty(name) ? null : name;
    }

    private static bool Has(List<SelectOption> live, string id) => live.Any(o => o.Id == id);

    private static CellValue? ToText(CellValue cell, string tag, List<SelectOption> live)
    {
        string? text = cell switch
        {
            TextCell t => t.Value,
            NumberCell n => DatabaseJson.FormatNumber(n.Value),
            OptionCell o => NameOf(live, o.OptionId),
            MultiCell m => JoinNames(live, m.OptionIds),
            DateCell d => d.Value.Start,
            _ => null,
        };
        return text is null ? null : new TextCell(tag, text);
    }

    private static string? JoinNames(List<SelectOption> live, IReadOnlyList<string> ids)
    {
        var names = ids.Select(id => NameOf(live, id)).OfType<string>().ToList();
        return names.Count == 0 ? null : string.Join(", ", names);
    }

    /// <summary>
    /// The text a number or date is read from. That is a text or the name of a live option. A value that a type
    /// change made into an option then reads back.
    /// </summary>
    private static string? SourceText(CellValue cell, List<SelectOption> live) => cell switch
    {
        TextCell t => t.Value,
        OptionCell o => NameOf(live, o.OptionId),
        _ => null,
    };

    private static CellValue? ToNumber(CellValue cell, List<SelectOption> live)
    {
        if (SourceText(cell, live) is not { } source)
            return null;

        var trimmed = TrimAscii(source);
        if (!NumberText().IsMatch(trimmed))
            return null;

        var value = double.Parse(trimmed, NumberStyles.Float, CultureInfo.InvariantCulture);
        // Negative zero is stored as zero.
        return double.IsFinite(value) ? new NumberCell(value == 0 ? 0 : value) : null;
    }

    private static CellValue? ToOption(CellValue cell, string tag, List<SelectOption> live)
    {
        var id = cell switch
        {
            TextCell t => IdNamed(live, t.Value),
            OptionCell o => Has(live, o.OptionId) ? o.OptionId : null,
            MultiCell m => m.OptionIds.FirstOrDefault(i => Has(live, i)),
            _ => null,
        };
        return id is null ? null : new OptionCell(tag, id);
    }

    private static CellValue? ToMulti(CellValue cell, List<SelectOption> live)
    {
        var id = cell switch
        {
            TextCell t => IdNamed(live, t.Value),
            OptionCell o => Has(live, o.OptionId) ? o.OptionId : null,
            _ => null,
        };
        return id is null ? null : new MultiCell([id]);
    }

    private static CellValue? ToDate(CellValue cell, List<SelectOption> live)
    {
        if (SourceText(cell, live) is not { } source)
            return null;

        var start = TrimAscii(source);
        return DateValueCodec.TryParseWall(start, out _) ? new DateCell(new DateValue(start, null, null)) : null;
    }

    // .NET Trim and JS trim drop different characters. Both sides therefore trim ASCII whitespace only.
    private static string TrimAscii(string text) => text.Trim(' ', '\t', '\n', '\r', '\f', '\v');
}
