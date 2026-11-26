using System.Security;

using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Host.Startup;

namespace Mnemo.Host.Tests.Startup;

/// <summary>
/// Reconciling for real needs a login session to register against, which this suite
/// does not have. What it can drive directly: where the mac and linux entries live,
/// what they say, and how the file on disk tracks the enabled flag once a path and a
/// composer are handed to it.
/// </summary>
public sealed class LaunchAtStartupServiceTests
{
    [Fact]
    public void MacLaunchAgentPath_SitsUnderLibraryLaunchAgents()
    {
        var expected = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            "Library",
            "LaunchAgents",
            "com.mnemo.app.plist");

        Assert.Equal(expected, LaunchAtStartupService.MacLaunchAgentPath());
    }

    [Fact]
    public void ComposeMacLaunchAgent_RunsTheExecutableAtLoadAndNotKeptAlive()
    {
        var plist = LaunchAtStartupService.ComposeMacLaunchAgent("/Applications/Mnemo.app/Contents/MacOS/Mnemo");

        Assert.Contains("<key>Label</key>", plist);
        Assert.Contains("<string>com.mnemo.app</string>", plist);
        Assert.Contains("<string>/Applications/Mnemo.app/Contents/MacOS/Mnemo</string>", plist);
        Assert.Contains("<key>RunAtLoad</key>", plist);
        Assert.Contains("<true/>", plist);
        // RunAtLoad and not KeepAlive: quitting the app should not have launchd relaunch it.
        Assert.DoesNotContain("KeepAlive", plist);
    }

    [Fact]
    public void ComposeMacLaunchAgent_XmlEscapesTheExecutablePath()
    {
        const string executable = "/Users/A & B/Mnemo";

        var plist = LaunchAtStartupService.ComposeMacLaunchAgent(executable);

        Assert.Contains(SecurityElement.Escape(executable)!, plist);
        Assert.DoesNotContain("A & B", plist);
    }

    [Fact]
    public void ComposeMacLaunchAgent_NamesTheBundleWhenKnown()
    {
        var plist = LaunchAtStartupService.ComposeMacLaunchAgent("/Applications/Mnemo.app/Contents/MacOS/Mnemo", "com.example.mnemo");

        Assert.Contains("    <true/>\n    <key>AssociatedBundleIdentifiers</key>\n    <array>\n        <string>com.example.mnemo</string>\n    </array>\n</dict>", plist.ReplaceLineEndings("\n"));
        Assert.DoesNotContain("AssociatedBundleIdentifiers", LaunchAtStartupService.ComposeMacLaunchAgent("/opt/Mnemo"));
    }

    [Fact]
    public void ReadMacBundleIdentifier_ReadsTheInfoPlistBesideMacOs()
    {
        var root = Path.Combine(Path.GetTempPath(), "mnemo-bundle-" + Guid.NewGuid().ToString("N"));
        var macOs = Directory.CreateDirectory(Path.Combine(root, "Mnemo.app", "Contents", "MacOS")).FullName;
        try
        {
            var executable = Path.Combine(macOs, "Mnemo.Host");
            Assert.Null(LaunchAtStartupService.ReadMacBundleIdentifier(executable));

            File.WriteAllText(Path.Combine(macOs, "..", "Info.plist"), """
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
                <plist version="1.0">
                <dict>
                    <key>CFBundleName</key>
                    <string>Mnemo</string>
                    <key>CFBundleIdentifier</key>
                    <string>Mnemo.Desktop.V2</string>
                </dict>
                </plist>
                """);
            Assert.Equal("Mnemo.Desktop.V2", LaunchAtStartupService.ReadMacBundleIdentifier(executable));

            File.WriteAllBytes(Path.Combine(macOs, "..", "Info.plist"), "bplist00"u8.ToArray());
            Assert.Null(LaunchAtStartupService.ReadMacBundleIdentifier(executable));

            Assert.Null(LaunchAtStartupService.ReadMacBundleIdentifier(Path.Combine(root, "Mnemo.Host")));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ComposeLinuxAutostart_QuotesTheExecutableForTheDesktopEntrySpec()
    {
        var entry = LaunchAtStartupService.ComposeLinuxAutostart("/opt/My Programs/Mnemo/mnemo");

        Assert.Contains("[Desktop Entry]", entry);
        Assert.Contains("Exec=\"/opt/My Programs/Mnemo/mnemo\"", entry);
        Assert.Contains("X-GNOME-Autostart-enabled=true", entry);
    }

    [Theory]
    [InlineData("/opt/Mnemo 100%/mnemo", "/opt/Mnemo 100%%/mnemo")]
    [InlineData("/opt/$HOME/mnemo", @"/opt/\\$HOME/mnemo")]
    [InlineData("/opt/`id`/mnemo", @"/opt/\\`id\\`/mnemo")]
    [InlineData("/opt/a\"b/mnemo", "/opt/a\\\\\"b/mnemo")]
    [InlineData(@"/opt/a\b/mnemo", @"/opt/a\\\\b/mnemo")]
    [InlineData("/opt/a\nb\tc\rd/mnemo", @"/opt/a\nb\tc\rd/mnemo")]
    public void ComposeLinuxAutostart_EscapesTheExecutableInsideTheQuotes(string executable, string escaped)
    {
        var entry = LaunchAtStartupService.ComposeLinuxAutostart(executable);

        Assert.Contains($"Exec=\"{escaped}\"", entry);
    }

    [Fact]
    public void LinuxAutostartPath_UsesXdgConfigHome_WhenSet()
    {
        using var scope = new EnvironmentVariableScope("XDG_CONFIG_HOME", "/custom/config");

        Assert.Equal(
            Path.Combine("/custom/config", "autostart", "mnemo.desktop"),
            LaunchAtStartupService.LinuxAutostartPath());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void LinuxAutostartPath_FallsBackToDotConfig_WhenXdgConfigHomeIsUnset(string? xdgConfigHome)
    {
        using var scope = new EnvironmentVariableScope("XDG_CONFIG_HOME", xdgConfigHome);

        var expected = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".config",
            "autostart",
            "mnemo.desktop");

        Assert.Equal(expected, LaunchAtStartupService.LinuxAutostartPath());
    }

    [Fact]
    public void ResolveAutostartExecutable_PrefersAppImage_OnLinuxWhenSet()
    {
        var executable = LaunchAtStartupService.ResolveAutostartExecutable(
            isLinux: true,
            appImage: "/home/user/Applications/Mnemo.AppImage",
            processPath: "/tmp/.mount_MnemoAbCdEf/usr/bin/Mnemo.Host");

        Assert.Equal("/home/user/Applications/Mnemo.AppImage", executable);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void ResolveAutostartExecutable_FallsBackToProcessPath_OnLinuxWhenAppImageIsUnset(string? appImage)
    {
        var executable = LaunchAtStartupService.ResolveAutostartExecutable(
            isLinux: true,
            appImage: appImage,
            processPath: "/opt/Mnemo/Mnemo.Host");

        Assert.Equal("/opt/Mnemo/Mnemo.Host", executable);
    }

    [Fact]
    public void ResolveAutostartExecutable_IgnoresAppImage_WhenNotLinux()
    {
        // Mac has no AppImage runtime, and its own executable never moves out from under
        // itself the way a squashfs mount does, so processPath is already the right answer.
        var executable = LaunchAtStartupService.ResolveAutostartExecutable(
            isLinux: false,
            appImage: "/home/user/Applications/Mnemo.AppImage",
            processPath: "/Applications/Mnemo.app/Contents/MacOS/Mnemo");

        Assert.Equal("/Applications/Mnemo.app/Contents/MacOS/Mnemo", executable);
    }

    [Fact]
    public void ApplyToFile_WritesTheComposedContent_WhenEnabled()
    {
        using var directory = new TemporaryDirectory();
        using var service = new LaunchAtStartupService(new FakeSettings(), new FakeLogger());
        var path = Path.Combine(directory.Path, "entry.txt");

        service.ApplyToFile(true, path, _ => "composed content");

        Assert.True(File.Exists(path));
        Assert.Equal("composed content", File.ReadAllText(path));
    }

    [Fact]
    public void ApplyToFile_CreatesTheParentDirectory_WhenItDoesNotExistYet()
    {
        using var directory = new TemporaryDirectory();
        using var service = new LaunchAtStartupService(new FakeSettings(), new FakeLogger());
        var path = Path.Combine(directory.Path, "nested", "autostart", "entry.txt");

        service.ApplyToFile(true, path, _ => "composed content");

        Assert.True(File.Exists(path));
    }

    [Fact]
    public void ApplyToFile_DoesNotRewriteTheFile_WhenTheComposedContentIsUnchanged()
    {
        // Reconcile runs on every boot; a file that already says the right thing should
        // not have its timestamp churned for no change.
        using var directory = new TemporaryDirectory();
        using var service = new LaunchAtStartupService(new FakeSettings(), new FakeLogger());
        var path = Path.Combine(directory.Path, "entry.txt");

        service.ApplyToFile(true, path, _ => "same content");
        var firstWrite = File.GetLastWriteTimeUtc(path);

        service.ApplyToFile(true, path, _ => "same content");

        Assert.Equal(firstWrite, File.GetLastWriteTimeUtc(path));
    }

    [Fact]
    public void ApplyToFile_RemovesAnExistingFile_WhenDisabled()
    {
        using var directory = new TemporaryDirectory();
        var path = Path.Combine(directory.Path, "entry.txt");
        File.WriteAllText(path, "stale");
        using var service = new LaunchAtStartupService(new FakeSettings(), new FakeLogger());

        service.ApplyToFile(false, path, _ => "composed content");

        Assert.False(File.Exists(path));
    }

    [Fact]
    public void ApplyToFile_DoesNothing_WhenDisabledAndNoFileExists()
    {
        using var directory = new TemporaryDirectory();
        var path = Path.Combine(directory.Path, "entry.txt");
        using var service = new LaunchAtStartupService(new FakeSettings(), new FakeLogger());

        service.ApplyToFile(false, path, _ => "composed content");

        Assert.False(File.Exists(path));
    }

    /// <summary>
    /// Sets one environment variable for the duration of a test and restores whatever
    /// was there before on dispose. Safe without cross-test isolation: <c>XDG_CONFIG_HOME</c>
    /// is read nowhere else in the codebase, so no other test observes the change.
    /// </summary>
    private sealed class EnvironmentVariableScope : IDisposable
    {
        private readonly string _name;
        private readonly string? _previous;

        public EnvironmentVariableScope(string name, string? value)
        {
            _name = name;
            _previous = Environment.GetEnvironmentVariable(name);
            Environment.SetEnvironmentVariable(name, value);
        }

        public void Dispose() => Environment.SetEnvironmentVariable(_name, _previous);
    }

    private sealed class TemporaryDirectory : IDisposable
    {
        public string Path { get; } =
            System.IO.Path.Combine(System.IO.Path.GetTempPath(), "mnemo-launch-at-startup-tests", Guid.NewGuid().ToString("N"));

        public TemporaryDirectory() => Directory.CreateDirectory(Path);

        public void Dispose()
        {
            if (Directory.Exists(Path))
                Directory.Delete(Path, recursive: true);
        }
    }

    private sealed class FakeSettings : ISettingsService
    {
        public event EventHandler<string>? SettingChanged;

        public Task<T> GetAsync<T>(string key, T defaultValue = default!) => Task.FromResult(defaultValue);

        public Task SetAsync<T>(string key, T value)
        {
            SettingChanged?.Invoke(this, key);
            return Task.CompletedTask;
        }

        public Task<bool> ExistsAsync(string key) => Task.FromResult(false);
    }

    private sealed class FakeLogger : ILoggerService
    {
        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }
}
