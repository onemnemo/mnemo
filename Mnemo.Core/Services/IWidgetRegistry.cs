using System.Collections.Generic;

namespace Mnemo.Core.Services;

public interface IWidgetRegistry
{
    /// <summary>Throws when a descriptor with the same WidgetId already exists.</summary>
    void Register(IWidgetDescriptor descriptor);

    IReadOnlyList<IWidgetDescriptor> AvailableDescriptors { get; }

    /// <summary>Returns null for an unknown id including an uninstalled extension.</summary>
    IWidgetDescriptor? GetDescriptor(string widgetId);
}
