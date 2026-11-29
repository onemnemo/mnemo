namespace Mnemo.Host.Lifecycle;

// Only Windows has a per-app install folder. Other platforms always answer false.
public static class LegacyInstallDetector
{
    // This app ships as Mnemo.Desktop.V2, so the legacy pack id is Mnemo.Desktop.
    private const string LegacyPackId = "Mnemo.Desktop";
    private const string LegacyExecutableName = "Mnemo.UI.exe";

    internal static string LegacyExecutablePath(string localAppData) =>
        Path.Combine(localAppData, LegacyPackId, "current", LegacyExecutableName);

    public static bool IsPresent(string? localAppDataOverride = null)
    {
        if (!OperatingSystem.IsWindows())
            return false;

        var localAppData = localAppDataOverride ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrWhiteSpace(localAppData))
            return false;

        return File.Exists(LegacyExecutablePath(localAppData));
    }
}
