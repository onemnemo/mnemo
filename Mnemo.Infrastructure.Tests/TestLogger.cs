using System.Collections.Concurrent;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Tests;

internal sealed class TestLogger : ILoggerService
{
    private readonly ConcurrentQueue<TestLogEntry> _entries = new();

    public IReadOnlyList<TestLogEntry> Entries => [.. _entries];

    public IReadOnlyList<TestLogEntry> Errors => Entries.Where(e => e.Level >= LogLevel.Error).ToList();

    public void Log(LogLevel level, string category, string message, Exception? exception = null)
    {
        _entries.Enqueue(new TestLogEntry(level, category, message, exception));
        if (level >= LogLevel.Error)
            Console.Error.WriteLine($"[{level}] {category}: {message}{(exception is null ? string.Empty : Environment.NewLine + exception)}");
    }
}

internal sealed record TestLogEntry(LogLevel Level, string Category, string Message, Exception? Exception);
