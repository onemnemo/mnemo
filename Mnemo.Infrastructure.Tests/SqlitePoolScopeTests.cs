using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;

namespace Mnemo.Infrastructure.Tests;

public class SqlitePoolScopeTests
{
    private static readonly string[] ScannedProjects =
    [
        "Mnemo.Core",
        "Mnemo.Infrastructure",
        "Mnemo.Infrastructure.Tests",
        "Mnemo.Host",
        "Mnemo.Host.Tests",
        "Mnemo.SpanFixtureGen"
    ];

    private static readonly Regex ProcessWideClear = new(
        @"SqliteConnection\s*\.\s*ClearAllPools\s*\(",
        RegexOptions.Compiled);

    [Fact]
    public void No_source_file_clears_every_sqlite_pool_in_the_process()
    {
        var root = RepositoryRoot();
        var offenders = new List<string>();
        var scanned = 0;

        foreach (var project in ScannedProjects)
        {
            var directory = Path.Combine(root, project);
            Assert.True(Directory.Exists(directory), $"Expected a project directory at {directory}.");

            foreach (var file in Directory.EnumerateFiles(directory, "*.cs", SearchOption.AllDirectories))
            {
                if (file.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}", StringComparison.Ordinal)
                    || file.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
                {
                    continue;
                }

                scanned++;
                var lines = File.ReadAllLines(file);
                for (var i = 0; i < lines.Length; i++)
                {
                    if (ProcessWideClear.IsMatch(WithoutLineComment(lines[i])))
                        offenders.Add($"{Path.GetRelativePath(root, file)}({i + 1})");
                }
            }
        }

        Assert.True(scanned > 900, $"Expected to scan the whole repository, read only {scanned} files.");

        Assert.True(
            offenders.Count == 0,
            "Clear the pool for one connection string instead, or open the database with Pooling=False:"
            + Environment.NewLine + string.Join(Environment.NewLine, offenders));
    }

    private static string WithoutLineComment(string line)
    {
        var marker = line.IndexOf("//", StringComparison.Ordinal);
        return marker < 0 ? line : line[..marker];
    }

    private static string RepositoryRoot([CallerFilePath] string here = "")
    {
        var project = new DirectoryInfo(Path.GetDirectoryName(here)!);
        return project.Parent!.FullName;
    }
}
