using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Host.Startup;

// A WinExe startup fault otherwise looks like nothing happened.
internal static class FatalDialog
{
    private const uint MessageBoxOk = 0x00000000;
    private const uint MessageBoxIconError = 0x00000010;
    private const uint MessageBoxIconWarning = 0x00000030;
    private const uint MessageBoxSetForeground = 0x00010000;
    private const uint MessageBoxTopMost = 0x00040000;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    public static void ShowStartupFailure(Exception error)
    {
        if (IsNewerData(error))
            ShowError(StartupText.Get("StartupFailedTitle"), StartupText.Get("NewerDataBody"));
        else
            Show(error, StartupText.Get("StartupFailedTitle"));
    }

    internal static bool IsNewerData(Exception error)
    {
        for (Exception? current = error; current is not null; current = current.InnerException)
        {
            if (current is NewerSchemaException)
                return true;
        }

        return false;
    }

    // The app was running so a person may have lost work.
    public static void ShowCrash(Exception error) => Show(error, StartupText.Get("StoppedTitle"));

    public static void ShowNotice(string title, string message) => Show(message, title, isError: false);

    public static void ShowError(string title, string message) => Show(message, title, isError: true);

    private static void Show(Exception error, string title) =>
        Show(ComposeMessage(error, title, SafeLogsDirectory(), StartupText.Get("DetailsWrittenTo")), title, isError: true);

    // Never throws since a second fault would replace the first.
    private static void Show(string message, string title, bool isError)
    {
        // A service or CI run must not be blocked by a modal.
        // UserInteractive is reliable only on Windows so the Linux path checks for a display itself.
        if (!Environment.UserInteractive)
            return;

        try
        {
            if (OperatingSystem.IsWindows())
            {
                ShowOnWindows(message, title, isError);
                return;
            }

            // Writing first keeps the text even when every dialog helper is missing.
            Console.Error.WriteLine($"{title}{Environment.NewLine}{message}");

            if (OperatingSystem.IsMacOS())
                ShowOnMacOS(message, title, isError);
            else if (OperatingSystem.IsLinux())
                ShowOnLinux(message, title, isError);
        }
        catch
        {
        }
    }

    [SupportedOSPlatform("windows")]
    private static void ShowOnWindows(string message, string title, bool isError) =>
        MessageBoxW(
            IntPtr.Zero,
            message,
            title,
            MessageBoxOk | (isError ? MessageBoxIconError : MessageBoxIconWarning) | MessageBoxSetForeground | MessageBoxTopMost);

    // The message is passed as an argv argument so a quote in it cannot change the script.
    private static void ShowOnMacOS(string message, string title, bool isError) =>
        Run("/usr/bin/osascript",
            "-e", "on run argv",
            "-e", $"display dialog (item 1 of argv) with title \"{title}\" buttons {{\"OK\"}} default button \"OK\" with icon {(isError ? "stop" : "caution")}",
            "-e", "end run",
            message);

    private static void ShowOnLinux(string message, string title, bool isError)
    {
        // A helper waiting on a missing display would hold a dying process open.
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY"))
            && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WAYLAND_DISPLAY")))
            return;

        if (Run("zenity", isError ? "--error" : "--warning", "--title", title, "--text", message))
            return;

        if (Run("kdialog", "--title", title, isError ? "--error" : "--sorry", message))
            return;

        Run("xmessage", "-center", message);
    }

    // Output is not redirected since an undrained pipe would deadlock the wait.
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

    // The logs directory is passed in so the wording can be tested.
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
            // Resolving the data root may be the fault itself so the message must work without it.
            return null;
        }
    }
}
