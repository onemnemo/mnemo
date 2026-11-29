namespace Mnemo.Host.Branding;

public interface IShortcutIconSync
{
    /// <summary>A shortcut that already shows the right icon is left alone and not counted.</summary>
    Task<int> ApplyAsync(string? iconFile);
}
