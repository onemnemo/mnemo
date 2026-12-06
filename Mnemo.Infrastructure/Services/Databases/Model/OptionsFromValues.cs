using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// What changing a property to select, multi or status does to its text cells: each distinct text becomes
/// an option and the cell points at it, so the value keeps showing. Only text, url, email and phone cells
/// are read; an option, number, date or other cell stays as it is and reads through <see cref="CellConversion"/>.
/// </summary>
public static class OptionsFromValues
{
    /// <summary>The joiner a multi cell uses to read as text, and so the splitter back.</summary>
    private const string Separator = ", ";

    /// <summary>The options the property ends with and the rewrite for each row's cells.</summary>
    public sealed record Plan(
        IReadOnlyList<Element<SelectOption>> Options,
        Func<IReadOnlyDictionary<string, CellValue>, IReadOnlyDictionary<string, CellValue>?> Rewrite);

    /// <summary>
    /// Plans the change of <paramref name="property"/> to <paramref name="toType"/> (select, multi or status)
    /// over <paramref name="rows"/>, which are read in order, so options come in order of first use. A name is
    /// trimmed of ASCII whitespace like <see cref="CellConversion"/> does, and matches a live option by exact
    /// name before a new one is made. A name longer than <paramref name="maxName"/> makes no option, and a cell
    /// holding one stays text as it was, whole. A multi cell is split on ", ", with empty parts dropped and
    /// repeats removed. New options have no colour; for status they, and existing options with no group,
    /// get group <c>todo</c>. <paramref name="mint"/> returns a new option id each call.
    /// </summary>
    public static Plan Make(
        DatabaseProperty property,
        string toType,
        IReadOnlyList<DatabaseRow> rows,
        int maxName,
        Func<string> mint)
    {
        var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
        if (toType == PropertyTypes.Status)
        {
            for (var i = 0; i < options.Count; i++)
            {
                if (options[i].Item is { Group: null } bare)
                    options[i] = Element<SelectOption>.Of(bare with { Group = StatusGroups.Todo });
            }
        }

        var idByName = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var element in options)
        {
            if (element.Item is { Deleted: not true, Name: { } name } option)
                idByName.TryAdd(name, option.Id);
        }

        var isMulti = toType == PropertyTypes.Multi;
        var minted = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in rows)
        {
            if (!row.Values.TryGetValue(property.Id, out var cell) || NamesOf(cell, isMulti, maxName) is not { } names)
                continue;

            foreach (var name in names)
            {
                if (idByName.ContainsKey(name) || minted.ContainsKey(name))
                    continue;

                var id = mint();
                minted[name] = id;
                options.Add(Element<SelectOption>.Of(new SelectOption(id)
                {
                    Name = name,
                    Group = toType == PropertyTypes.Status ? StatusGroups.Todo : null,
                }));
            }
        }

        string IdFor(string name) => idByName.TryGetValue(name, out var existing) ? existing : minted[name];

        return new Plan(options, values =>
        {
            if (!values.TryGetValue(property.Id, out var cell) || NamesOf(cell, isMulti, maxName) is not { } names)
                return null;

            CellValue next = isMulti
                ? new MultiCell([.. names.Select(IdFor)])
                : new OptionCell(toType, IdFor(names[0]));
            return new Dictionary<string, CellValue>(values, StringComparer.Ordinal) { [property.Id] = next };
        });
    }

    /// <summary>
    /// The names a text cell turns into, or null when the cell is not text, holds no name, or holds a name
    /// over the limit. A single type takes the whole trimmed text as one name.
    /// </summary>
    private static List<string>? NamesOf(CellValue cell, bool split, int maxName)
    {
        if (cell is not TextCell text)
            return null;

        var names = new List<string>();
        foreach (var part in split ? text.Value.Split(Separator) : new[] { text.Value })
        {
            var name = part.Trim(' ', '\t', '\n', '\r', '\f', '\v');
            if (name.Length == 0)
                continue;
            if (name.Length > maxName)
                return null;
            if (!names.Contains(name))
                names.Add(name);
        }

        return names.Count == 0 ? null : names;
    }
}
