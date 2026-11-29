using Mnemo.Core.Models.Widgets;

namespace Mnemo.Host.Contracts;

/// <summary>
/// Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.
/// The store re-stamps SchemaVersion on every save so a stale client value cannot downgrade the row.
/// </summary>
public sealed record OverviewLayoutDto(
    int SchemaVersion,
    string ProfileId,
    IReadOnlyList<WidgetInstanceDto> Widgets)
{
    public static OverviewLayoutDto FromModel(OverviewLayout model) => new(
        model.SchemaVersion,
        model.ProfileId,
        model.Widgets.Select(WidgetInstanceDto.FromModel).ToList());
}

/// <summary>
/// A Column or Row of -1 means unassigned and the layout engine places such a widget in the first free cell.
/// Settings values are culture invariant strings.
/// </summary>
public sealed record WidgetInstanceDto(
    Guid InstanceId,
    string WidgetId,
    WidgetSizeDto Size,
    int Column,
    int Row,
    int Order,
    IReadOnlyDictionary<string, string> Settings)
{
    public static WidgetInstanceDto FromModel(WidgetInstance model) => new(
        model.InstanceId,
        model.WidgetId,
        WidgetSizeDto.FromModel(model.Size),
        model.Column,
        model.Row,
        model.Order,
        model.Settings);
}

/// <summary>A column and row span in grid units. Never pixels.</summary>
public sealed record WidgetSizeDto(int Columns, int Rows)
{
    public static WidgetSizeDto FromModel(WidgetSize model) => new(model.Columns, model.Rows);
}
