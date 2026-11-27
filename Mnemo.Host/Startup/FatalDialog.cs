using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Startup;

/// <summary>
/// The last-ditch way to tell a person that the app is not going to start.
/// </summary>
/// <remarks>
/// The packaged app is a WinExe, so a fault on the way up otherwise looks like
/// double-clicking the shortcut and having nothing happen at all. That turns
/// every report into "it doesn't work", and leaves the log file that does have
/// the fault in it sitting in a folder the person was never told about. This
/// says what broke and where to look, which is the difference between a
/// diagnosable alpha and a silent one.
/// </remarks>
internal static class FatalDialog
{
    private const uint MessageBoxOk = 0x00000000;
    private const uint MessageBoxIconError = 0x00000010;
    private const uint MessageBoxIconWarning = 0x00000030;
    private const uint MessageBoxSetForeground = 0x00010000;
    private const uint MessageBoxTopMost = 0x00040000;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    /// <summary>Reports a fault that stopped the app from starting at all.</summary>
    public static void ShowStartupFailure(Exception error) => Show(error, StartupText.Get("StartupFailedTitle"));

    /// <summary>
    /// Reports a fault that has brought the running app down.
    /// </summary>
    /// <remarks>
    /// Worth telling apart from a startup failure, because the two send a person to
    /// different places: one never opened, and the other was working a moment ago and
    /// took whatever was on screen with it.
    /// </remarks>
    public static void ShowCrash(Exception error) => Show(error, StartupText.Get("StoppedTitle"));

    /// <summary>
    /// Explains why a launch ended without a window when nothing is broken. Never throws.
    /// </summary>
    public static void ShowNotice(string title, string message) => Show(message, title, isError: false);

    /// <summary>Reports a fault whose message is already written for a person. Never throws.</summary>
    public static void ShowError(string title, string message) => Show(message, title, isError: true);

    private static void Show(Exception error, string title) =>
        Show(ComposeMessage(error, title, SafeLogsDirectory(), StartupText.Get("DetailsWrittenTo")), title, isError: true);

    /// <summary>
    /// Shows the message if anyone can see it. Never throws: a second fault raised while
    /// reporting the first would replace it.
    /// </summary>
    private static void Show(string message, string title, bool isError)
    {
        // A service or a CI run has no desktop to put a modal on and must not be
        // blocked by one. This is only ever false on Windows: .NET reports every
        // unix process as interactive, so the platform paths below do their own
        // check for whether anything is there to draw on.
        if (!Environment.UserInteractive)
            return;

        try
        {
            if (OperatingSystem.IsWindows())
            {
                ShowOnWindows(message, title, isError);
                return;
            }

            // A packaged mac or linux build has no console either, but it can be
            // started from one, and that is how the first run on a new platform
            // usually happens. Writing first means the text survives even when
            // every dialog helper below turns out to be missing.
            Console.Error.WriteLine($"{title}{Environment.NewLine}{message}");

            if (OperatingSystem.IsMacOS())
                ShowOnMacOS(message, title, isError);
            else if (OperatingSystem.IsLinux())
                ShowOnLinux(message, title, isError);
        }
        catch
        {
            // Nothing left to report to.
        }
    }

    [SupportedOSPlatform("windows")]
    private static void ShowOnWindows(string message, string title, bool isError) =>
        MessageBoxW(
            IntPtr.Zero,
            message,
            title,
            MessageBoxOk | (isError ? MessageBoxIconError : MessageBoxIconWarning) | MessageBoxSetForeground | MessageBoxTopMost);

    /// <remarks>
    /// osascript is part of the base system, so this needs nothing installed. The
    /// message is passed as an argument and read out of <c>argv</c> rather than
    /// pasted into the script text, so a fault message containing a quote cannot
    /// change what AppleScript ends up running.
    /// </remarks>
    private static void ShowOnMacOS(string message, string title, bool isError) =>
        Run("/usr/bin/osascript",
            "-e", "on run argv",
            "-e", $"display dialog (item 1 of argv) with title \"{title}\" buttons {{\"OK\"}} default button \"OK\" with icon {(isError ? "stop" : "caution")}",
            "-e", "end run",
            message);

    /// <remarks>
    /// Nothing is guaranteed to be installed on a linux desktop, so this walks the
    /// usual set and stops at the first one that runs: zenity ships with GNOME,
    /// kdialog with KDE, and xmessage with X itself.
    /// </remarks>
    private static void ShowOnLinux(string message, string title, bool isError)
    {
        // No session means nobody to show a dialog to, and a helper left waiting on a
        // display that is not there would hold a dying process open indefinitely.
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY"))
            && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WAYLAND_DISPLAY")))
            return;

        if (Run("zenity", isError ? "--error" : "--warning", "--title", title, "--text", message))
            return;

        if (Run("kdialog", "--title", title, isError ? "--error" : "--sorry", message))
            return;

        Run("xmessage", "-center", message);
    }

    /// <summary>
    /// Runs a dialog helper to completion, reporting whether it was there to run.
    /// </summary>
    /// <remarks>
    /// Output is deliberately left attached to this process rather than redirected:
    /// draining a pipe correctly costs more than it is worth here, and an undrained
    /// one deadlocks the wait as soon as a helper writes enough warnings to fill it.
    /// </remarks>
    private static bool Run(string fileName, params string[] arguments)
    {
        try
        {
            var startInfo = new ProcessStartInfo(fileName) { UseShellExecute = false };
            foreach (var argument in arguments)
                startInfo.ArgumentList.Add(argument);

            using var process = Process.Start(startInfo);
            if (process is null)
                return false;

            process.WaitForExit();
            return process.ExitCode == 0;
        }
        catch
        {
            // A helper that is not installed throws rather than reporting a code.
            return false;
        }
    }

    /// <summary>
    /// Builds the text a person sees for a fault. The logs directory is passed in so the
    /// wording can be tested without a real data root.
    /// </summary>
    internal static string ComposeMessage(
        Exception error, string title, string? logsDirectory, string writtenTo = "The full details were written to:")
    {
        var detail = $"{error.GetType().Name}: {error.Message}";

        return logsDirectory is null
            ? $"{title}.{Environment.NewLine}{Environment.NewLine}{detail}"
            : $"{title}.{Environment.NewLine}{Environment.NewLine}{detail}"
              + $"{Environment.NewLine}{Environment.NewLine}{writtenTo}{Environment.NewLine}{logsDirectory}";
    }

    internal static string? SafeLogsDirectory()
    {
        try
        {
            return MnemoAppPaths.GetLogsDirectory();
        }
        catch
        {
            // Resolving the data root is itself a plausible cause of the fault
            // being reported, so the message has to work without it.
            return null;
        }
    }
}
