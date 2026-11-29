using System.Collections.Generic;

namespace Mnemo.Core.Models.Widgets;

public sealed record WidgetSettingSchema
{
    public required string Key { get; init; }

    public required string LabelKey { get; init; }

    public required WidgetSettingType Type { get; init; }

    public required string DefaultValue { get; init; }

    public double Minimum { get; init; }

    public double Maximum { get; init; }

    public double Step { get; init; } = 1;

    public IReadOnlyList<WidgetSettingOption> Options { get; init; } = [];
}
