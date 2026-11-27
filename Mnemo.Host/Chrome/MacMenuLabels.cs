using Mnemo.Core.Services;

namespace Mnemo.Host.Chrome;

/// <summary>
/// The text of the macOS menu bar in the app language. A label the localization service does not
/// have falls back to English so the menu is never blank.
/// </summary>
internal sealed record MacMenuLabels(
    string AppName,
    string Hide,
    string HideOthers,
    string ShowAll,
    string Quit,
    string Edit,
    string Undo,
    string Redo,
    string Cut,
    string Copy,
    string Paste,
    string SelectAll)
{
    private const string Namespace = "App";

    /// <summary>The name macOS shows for the first menu. It is the product name in every language.</summary>
    public const string ProductName = "Mnemo";

    public static MacMenuLabels From(ILocalizationService? localization)
    {
        string Label(string key, string english)
        {
            var text = localization?.GetString(key, Namespace);
            return string.IsNullOrEmpty(text) || text == key ? english : text;
        }

        return new MacMenuLabels(
            ProductName,
            Label("MacMenuHide", "Hide Mnemo"),
            Label("MacMenuHideOthers", "Hide Others"),
            Label("MacMenuShowAll", "Show All"),
            Label("MacMenuQuit", "Quit Mnemo"),
            Label("MacMenuEdit", "Edit"),
            Label("MacMenuUndo", "Undo"),
            Label("MacMenuRedo", "Redo"),
            Label("MacMenuCut", "Cut"),
            Label("MacMenuCopy", "Copy"),
            Label("MacMenuPaste", "Paste"),
            Label("MacMenuSelectAll", "Select All"));
    }
}
