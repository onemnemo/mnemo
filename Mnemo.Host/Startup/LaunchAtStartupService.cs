using System.Runtime.Versioning;
using System.Security;
using System.Xml;
using System.Xml.Linq;

using Mnemo.Core.Services;

namespace Mnemo.Host.Startup;

// Reconciled at boot since the setting can change while this process is not running.
public sealed class LaunchAtStartupService : IDisposable
{
    public const string SettingKey = "App.LaunchAtStartup";

    private const string Category = "Mnemo.Host";

    // Renaming it strands the old registration.
    private const string EntryName = "Mnemo";

    // Renaming it strands the old plist.
    private const string MacLaunchAgentLabel = "com.mnemo.app";

    // Renaming it strands the old file.
    private const string LinuxAutostartFileName = "mnemo.desktop";

    private readonly ISettingsService _settings;
    private readonly ILoggerService _logger;

    public LaunchAtStartupService(ISettingsService settings, ILoggerService logger)
    {
        _settings = settings;
        _logger = logger;
        _settings.SettingChanged += OnSettingChanged;
    }

    public void Dispose() => _settings.SettingChanged -= OnSettingChanged;

    public async Task ReconcileAsync()
    {
        try
        {
            var enabled = await _settings.GetAsync(SettingKey, false).ConfigureAwait(false);

            if (OperatingSystem.IsWindows())
                ApplyOnWindows(enabled);
            else if (OperatingSystem.IsMacOS())
                ApplyToFile(enabled, MacLaunchAgentPath(), exe => ComposeMacLaunchAgent(exe, ReadMacBundleIdentifier(exe)));
            else if (OperatingSystem.IsLinux())
                ApplyToFile(enabled, LinuxAutostartPath(), ComposeLinuxAutostart);
        }
        catch (Exception ex)
        {
            // Reported rather than failing a settings write or startup.
            _logger.Error(Category, "Could not apply the launch at startup setting.", ex);
        }
    }

    private void OnSettingChanged(object? sender, string key)
    {
        if (!string.Equals(key, SettingKey, StringComparison.Ordinal))
            return;

        // Registry work runs off the request thread.
        _ = Task.Run(ReconcileAsync);
    }

    [SupportedOSPlatform("windows")]
    private void ApplyOnWindows(bool enabled)
    {
        var current = WindowsRunKey.Read(EntryName);

        if (!enabled)
        {
            if (current is null)
                return;

            WindowsRunKey.Remove(EntryName);
            _logger.Info(Category, "Removed the launch at startup entry.");
            return;
        }

        var command = ResolveCommand();
        if (command is null)
        {
            _logger.Warning(Category, "Launch at startup is on, but this process has no resolvable executable path to register.");
            return;
        }

        if (string.Equals(current, command, StringComparison.OrdinalIgnoreCase))
            return;

        WindowsRunKey.Write(EntryName, command);
        _logger.Info(Category, $"Registered {command} to launch at startup.");
    }

    // The file on disk is the registration so deleting it deregisters.
    internal void ApplyToFile(bool enabled, string path, Func<string, string> compose)
    {
        if (!enabled)
        {
            if (!File.Exists(path))
                return;

            File.Delete(path);
            _logger.Info(Category, "Removed the launch at startup entry.");
            return;
        }

        var executable = ResolveAutostartExecutable(
            OperatingSystem.IsLinux(),
            Environment.GetEnvironmentVariable("APPIMAGE"),
            Environment.ProcessPath);
        if (string.IsNullOrWhiteSpace(executable))
        {
            _logger.Warning(Category, "Launch at startup is on, but this process has no resolvable executable path to register.");
            return;
        }

        var desired = compose(executable);

        // Skipped when unchanged so each boot does not rewrite the timestamp.
        if (File.Exists(path) && string.Equals(File.ReadAllText(path), desired, StringComparison.Ordinal))
            return;

        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, desired);
        _logger.Info(Category, $"Registered {executable} to launch at startup.");
    }

    // AppImage mounts disappear at exit so Linux prefers APPIMAGE.
    internal static string? ResolveAutostartExecutable(bool isLinux, string? appImage, string? processPath) =>
        isLinux && !string.IsNullOrWhiteSpace(appImage) ? appImage : processPath;

    internal static string MacLaunchAgentPath() =>
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            "Library",
            "LaunchAgents",
            $"{MacLaunchAgentLabel}.plist");

    // RunAtLoad not KeepAlive so a user who quits the app keeps it quit.
    // AssociatedBundleIdentifiers lets a signed build show as Mnemo in Login Items.
    internal static string ComposeMacLaunchAgent(string executable, string? bundleIdentifier = null)
    {
        var associated = string.IsNullOrWhiteSpace(bundleIdentifier)
            ? ""
            : $"""

                <key>AssociatedBundleIdentifiers</key>
                <array>
                    <string>{SecurityElement.Escape(bundleIdentifier)}</string>
                </array>
            """;

        return $"""
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0">
            <dict>
                <key>Label</key>
                <string>{MacLaunchAgentLabel}</string>
                <key>ProgramArguments</key>
                <array>
                    <string>{SecurityElement.Escape(executable)}</string>
                </array>
                <key>RunAtLoad</key>
                <true/>{associated}
            </dict>
            </plist>

            """;
    }

    internal static string? ReadMacBundleIdentifier(string executable)
    {
        var macOsDir = Path.GetDirectoryName(executable);
        if (macOsDir is null || Path.GetFileName(macOsDir) != "MacOS")
            return null;

        var infoPlist = Path.Combine(Path.GetDirectoryName(macOsDir)!, "Info.plist");
        try
        {
            if (!File.Exists(infoPlist))
                return null;

            using var reader = XmlReader.Create(infoPlist, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore });
            var dict = XDocument.Load(reader).Root?.Element("dict");
            var key = dict?.Elements("key").FirstOrDefault(k => k.Value == "CFBundleIdentifier");
            var value = key?.ElementsAfterSelf().FirstOrDefault()?.Value.Trim();
            return string.IsNullOrEmpty(value) ? null : value;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or XmlException)
        {
            return null;
        }
    }

    internal static string LinuxAutostartPath()
    {
        var configHome = Environment.GetEnvironmentVariable("XDG_CONFIG_HOME");
        if (string.IsNullOrWhiteSpace(configHome))
            configHome = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config");

        return Path.Combine(configHome, "autostart", LinuxAutostartFileName);
    }

    // Exec is quoted since install paths contain spaces.
    internal static string ComposeLinuxAutostart(string executable) =>
        $"""
        [Desktop Entry]
        Type=Application
        Name=Mnemo
        Exec="{EscapeLinuxExec(executable)}"
        Terminal=false
        X-GNOME-Autostart-enabled=true

        """;

    // Backslashes get extra escaping since the string rule applies before the quoting rule.
    // A percent sign starts a field code so a literal one is doubled.
    internal static string EscapeLinuxExec(string executable)
    {
        var escaped = new System.Text.StringBuilder(executable.Length + 8);
        foreach (var c in executable)
        {
            switch (c)
            {
                case '\\':
                    escaped.Append(@"\\\\");
                    break;
                case '"' or '`' or '$':
                    escaped.Append(@"\\").Append(c);
                    break;
                case '%':
                    escaped.Append("%%");
                    break;
                case '\n':
                    escaped.Append(@"\n");
                    break;
                case '\t':
                    escaped.Append(@"\t");
                    break;
                case '\r':
                    escaped.Append(@"\r");
                    break;
                default:
                    escaped.Append(c);
                    break;
            }
        }

        return escaped.ToString();
    }

    // Quoted since install paths often contain spaces.
    // Velopack keeps the app in a folder named current so the path survives updates.
    private static string? ResolveCommand()
    {
        var executable = Environment.ProcessPath;
        return string.IsNullOrWhiteSpace(executable) ? null : $"\"{executable}\"";
    }
}
