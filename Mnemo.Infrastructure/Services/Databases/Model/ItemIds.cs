using Mnemo.Core.Identity;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>New ids for the properties, options, views, filters and sorts of one database. None repeats an id the database has or one made here before.</summary>
public sealed class ItemIds
{
    private readonly SidGenerator _sids;
    private readonly HashSet<string> _taken;

    /// <summary>For a new database.</summary>
    public ItemIds(SidGenerator sids)
        : this(sids, [], [])
    {
    }

    public ItemIds(SidGenerator sids, DatabaseRecord record)
        : this(sids, record.Properties, record.Views)
    {
    }

    private ItemIds(SidGenerator sids, IReadOnlyList<Element<DatabaseProperty>> properties, IReadOnlyList<Element<DatabaseView>> views)
    {
        _sids = sids;
        _taken = DatabaseSchemaCodec.CollectIds(properties, views);
        _taken.Add(TitlePropertyId);
    }

    public string Next()
    {
        var id = _sids.Next(_taken, ItemIdLength);
        _taken.Add(id);
        return id;
    }
}
