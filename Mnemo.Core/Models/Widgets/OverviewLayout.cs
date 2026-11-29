using System.Collections.Generic;
using System.Linq;

namespace Mnemo.Core.Models.Widgets;

public sealed class OverviewLayout
{
    /// <summary>Bump it when the shape changes.</summary>
    public const int CurrentSchemaVersion = 3;

    public const string DefaultProfileId = "default";

    public int SchemaVersion { get; set; } = CurrentSchemaVersion;

    public string ProfileId { get; set; } = DefaultProfileId;

    public List<WidgetInstance> Widgets { get; set; } = new();

    public OverviewLayout Clone() => new()
    {
        SchemaVersion = SchemaVersion,
        ProfileId = ProfileId,
        Widgets = Widgets.Select(w => w.Clone()).ToList()
    };
}
