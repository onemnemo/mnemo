using System;
using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Models.Widgets;

public sealed record WidgetManifest
{
    public required string WidgetId { get; init; }

    public required string TranslationNamespace { get; init; }

    public string DisplayNameKey { get; init; } = "Title";

    public string DescriptionKey { get; init; } = "Description";

    public required string Author { get; init; }

    public string? SourceExtensionId { get; init; }

    public WidgetCategory Category { get; init; } = WidgetCategory.Statistics;

    public required string IconUri { get; init; }

    /// <summary>Must contain the default size.</summary>
    public required IReadOnlyList<WidgetSize> SupportedSizes { get; init; }

    public required WidgetSize DefaultSize { get; init; }

    public IReadOnlyList<WidgetSettingSchema> Settings { get; init; } = [];

    public bool IsConfigurable => Settings.Count > 0;

    public bool IsBuiltIn => string.IsNullOrEmpty(SourceExtensionId);

    public WidgetSize NearestSupportedSize(WidgetSize size)
    {
        if (SupportedSizes.Count == 0)
            return DefaultSize;
        if (SupportedSizes.Contains(size))
            return size;

        return SupportedSizes
            .OrderBy(s => Math.Abs(s.Columns - size.Columns))
            .ThenBy(s => Math.Abs(s.Rows - size.Rows))
            .First();
    }

    public Dictionary<string, string> CreateDefaultSettings()
    {
        var settings = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var schema in Settings)
            settings[schema.Key] = schema.DefaultValue;
        return settings;
    }
}
