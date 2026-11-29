using System.Runtime.CompilerServices;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Tests;

public static class TestDataRoot
{
    private static readonly string InstalledRoot =
        MnemoAppPaths.ResolveDataRoot(null, MnemoAppPaths.GetLocalApplicationData());

    private static readonly HashSet<string> EntriesBeforeTheRun = ReadInstalledEntries();

    public static string Root { get; } =
        Path.Combine(Path.GetTempPath(), "mnemo-tests", $"infrastructure-{Guid.NewGuid():N}");

    public static string InstalledProfileRoot => InstalledRoot;

    public static IReadOnlyList<string> FindInstalledProfileAdditions()
    {
        var current = ReadInstalledEntries();
        current.ExceptWith(EntriesBeforeTheRun);
        return [.. current.Order(StringComparer.Ordinal)];
    }

    [ModuleInitializer]
    internal static void Install()
    {
        Directory.CreateDirectory(Root);
        Environment.SetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable, Root);
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Remove();
    }

    private static HashSet<string> ReadInstalledEntries()
    {
        if (!Directory.Exists(InstalledRoot))
            return new HashSet<string>(StringComparer.Ordinal);

        return new HashSet<string>(
            Directory.EnumerateFileSystemEntries(InstalledRoot, "*", SearchOption.AllDirectories),
            StringComparer.Ordinal);
    }

    private static void Remove()
    {
        try
        {
            if (Directory.Exists(Root))
                Directory.Delete(Root, recursive: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"Could not remove the test data root at {Root}: {ex.Message}");
        }
    }
}
