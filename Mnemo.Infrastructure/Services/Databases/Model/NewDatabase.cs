using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

public static class NewDatabase
{
    /// <summary>
    /// The record of a new database. It has the Name property, <paramref name="columns"/> after it and one Table view
    /// that shows them all. The view has no name and <paramref name="nameColumn"/> may be empty. The web shows its
    /// own words for an empty name.
    /// </summary>
    public static DatabaseRecord Make(
        string id,
        string hostNoteId,
        string placement,
        string title,
        ItemIds ids,
        string nameColumn = "",
        IReadOnlyList<DatabaseProperty>? columns = null)
    {
        var name = new DatabaseProperty(TitlePropertyId)
        {
            Name = nameColumn,
            Type = PropertyTypes.Title,
            Config = new PropertyConfig(),
        };
        List<DatabaseProperty> properties = [name, .. columns ?? []];
        var view = new DatabaseView(ids.Next())
        {
            Name = string.Empty,
            Layout = Layouts.Table,
            Order = SortKeys.Between(null, null),
            Filters = [],
            Sorts = [],
            Visible = [.. properties.Select(property => property.Id)],
            Widths = new Dictionary<string, double>(),
            OpenIn = OpenModes.Peek,
        };
        return new DatabaseRecord(
            id,
            hostNoteId,
            placement,
            title,
            [.. properties.Select(Element<DatabaseProperty>.Of)],
            [Element<DatabaseView>.Of(view)],
            default,
            default);
    }
}
