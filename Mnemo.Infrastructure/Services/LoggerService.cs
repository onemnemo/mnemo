using System;
using System.IO;
using System.Text;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Services;

public class LoggerService : ILoggerService
{
    private const int RetentionDays = 14;

    private const long MaxFileBytes = 16L * 1024 * 1024;

    private readonly string _logDirectory;
    private readonly string _logFilePath;
    private readonly object _lock = new();

    /// <summary>Tracked rather than measured because an append must not stat the file each time.</summary>
    private long _fileBytes;

    public LoggerService()
    {
        _logDirectory = MnemoAppPaths.GetLogsDirectory();
        Directory.CreateDirectory(_logDirectory);
        _logFilePath = Path.Combine(_logDirectory, $"log_{DateTime.Now:yyyyMMdd}.txt");
        _fileBytes = LengthOf(_logFilePath);
        DeleteExpired();
    }

    public void Log(LogLevel level, string category, string message, Exception? exception = null)
    {
        var timestamp = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
        var logMessage = $"[{timestamp}] [{level}] [{category}] {message}";
        
        if (exception != null)
        {
            logMessage += $"{Environment.NewLine}Exception: {exception}";
        }

        // Console sink omits Debug so subprocess and verbose logs stay in the file only.
        if (level != LogLevel.Debug)
            Console.WriteLine(logMessage);
        
        lock (_lock)
        {
            try
            {
                RollIfOversized();
                var line = logMessage + Environment.NewLine;
                File.AppendAllText(_logFilePath, line);
                _fileBytes += Encoding.UTF8.GetByteCount(line);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[FATAL] Failed to write to log file: {ex.Message}");
            }
        }
    }

    // A limit stops a fault that logs from a retry or frame loop from filling the disk.
    private void RollIfOversized()
    {
        if (_fileBytes < MaxFileBytes)
            return;

        for (var index = 1; index < 1000; index++)
        {
            var candidate = Path.ChangeExtension(_logFilePath, $"{index}.txt");
            if (File.Exists(candidate))
                continue;

            File.Move(_logFilePath, candidate);
            _fileBytes = 0;
            return;
        }

        // A thousand rolls in one day signals a fault so the file is truncated instead of growing.
        File.WriteAllText(_logFilePath, string.Empty);
        _fileBytes = 0;
    }

    // Runs at startup since the directory grows by about one file a day and needs no timer.
    private void DeleteExpired()
    {
        try
        {
            var cutoff = DateTime.UtcNow.AddDays(-RetentionDays);

            foreach (var path in Directory.EnumerateFiles(_logDirectory, "log_*.txt"))
            {
                if (string.Equals(path, _logFilePath, StringComparison.OrdinalIgnoreCase))
                    continue;

                // Matches by write time so rolled files are covered without parsing both name shapes.
                if (File.GetLastWriteTimeUtc(path) < cutoff)
                    File.Delete(path);
            }
        }
        catch (Exception ex)
        {
            // Cleanup failures must never fail startup.
            Console.WriteLine($"[WARN] Failed to clean up old log files: {ex.Message}");
        }
    }

    private static long LengthOf(string path)
    {
        try
        {
            var info = new FileInfo(path);
            return info.Exists ? info.Length : 0;
        }
        catch
        {
            return 0;
        }
    }
}

