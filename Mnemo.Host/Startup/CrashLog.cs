using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Startup;

// Startup faults can happen before the logger exists so this writes to the log file directly.
public static class CrashLog
{
    public const string Category = "Mnemo.Host";

    private static readonly object FileGate = new();
    private static ILoggerService? _logger;

    // Before this call every write goes to the file fallback.
    public static void UseLogger(ILoggerService logger) => _logger = logger;

    public static void InstallProcessHandlers()
    {
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            var error = e.ExceptionObject as Exception;
            Write("Unhandled exception on a background thread.", error);

            // The dialog blocks since the runtime would end the process before anything is read.
            if (e.IsTerminating && error is not null)
                FatalDialog.ShowCrash(error);
        };

        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            // No dialog since this fires for harmless unobserved tasks and a modal would interrupt a working app.
            Write("Faulted task was never observed.", e.Exception);
            e.SetObserved();
        };
    }

    public static void Write(string message, Exception? error)
    {
        var logger = _logger;
        if (logger is not null)
        {
            try
            {
                logger.Critical(Category, message, error);
                return;
            }
            catch
            {
            }
        }

        WriteToFile(Format(message, error));
    }

    private static string Format(string message, Exception? error)
    {
        var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] [{LogLevel.Critical}] [{Category}] {message}";
        return error is null ? line : $"{line}{Environment.NewLine}Exception: {error}";
    }

    // Same file as the logger so a crash lands where testers already look.
    private static void WriteToFile(string line)
    {
        try
        {
            var directory = MnemoAppPaths.GetLogsDirectory();
            Directory.CreateDirectory(directory);
            var path = Path.Combine(directory, $"log_{DateTime.Now:yyyyMMdd}.txt");

            lock (FileGate)
            {
                File.AppendAllText(path, line + Environment.NewLine);
            }
        }
        catch
        {
            // Swallowed so an IO error does not replace the original fault.
        }
    }
}
