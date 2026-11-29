namespace Mnemo.Infrastructure.Modules.Overview;

/// <summary>Other readers map the end of this path onto their own asset registry rather than resolving it.</summary>
public static class WidgetIconAvares
{
    private const string Root = "avares://Mnemo.UI/Modules/Overview/Widgets";

    public static string Uri(string widgetFolder)
    {
        if (string.IsNullOrWhiteSpace(widgetFolder))
            throw new ArgumentException("Widget folder name is required.", nameof(widgetFolder));
        return $"{Root}/{widgetFolder.Trim().Trim('/')}/icon.svg";
    }
}
