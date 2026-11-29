using System.Collections.Generic;
using Mnemo.Core.Models.Widgets;

namespace Mnemo.Core.Services;

/// <summary>All placement goes through this engine and never through panels or code-behind.</summary>
public interface IWidgetLayoutEngine
{
    IReadOnlyList<WidgetPlacement> Pack(IReadOnlyList<WidgetSize> sizes, int columnCount);

    /// <remarks>Unassigned widgets take the first free cell. Nothing compacts upward.</remarks>
    IReadOnlyList<WidgetPlacement> Resolve(
        IReadOnlyList<WidgetDesiredPlacement> desired, int columnCount, int anchorIndex = -1);
}
