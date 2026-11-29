using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Widgets;

public sealed class WidgetInstance
{
    public Guid InstanceId { get; init; } = Guid.NewGuid();

    public required string WidgetId { get; init; }

    public WidgetSize Size { get; set; }

    public int Column { get; set; } = -1;

    public int Row { get; set; } = -1;

    /// <summary>Column and Row decide placement. Order does not.</summary>
    public int Order { get; set; }

    public Dictionary<string, string> Settings { get; set; } = new(StringComparer.Ordinal);

    public WidgetInstance Clone() => new()
    {
        InstanceId = InstanceId,
        WidgetId = WidgetId,
        Size = Size,
        Column = Column,
        Row = Row,
        Order = Order,
        Settings = new Dictionary<string, string>(Settings, StringComparer.Ordinal)
    };
}
