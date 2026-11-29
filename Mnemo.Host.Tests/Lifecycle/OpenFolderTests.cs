using Mnemo.Core.Enums;
using Mnemo.Host.Lifecycle;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;

using OpenFolderOutcome = Mnemo.Host.Lifecycle.LifecycleEndpoints.OpenFolderOutcome;

namespace Mnemo.Host.Tests.Lifecycle;

[CollectionDefinition(DataRootCollection.Name, DisableParallelization = true)]
public sealed class DataRootCollection
{
    public const string Name = "mnemo data root";
}

[Collection(DataRootCollection.Name)]
public sealed class OpenFolderTests
{
    [Fact]
    public void DataResolvesToTheAppsOwnRoot()
    {
        using var root = new TemporaryDataRoot();

        Assert.Equal(OpenFolderOutcome.Ready, ResolveFolder("data", out var path));
        Assert.Equal(root.Path, path);
    }

    [Fact]
    public void LogsResolvesToTheDirectoryTheLoggerWritesInto()
    {
        using var root = new TemporaryDataRoot();

        new LoggerService().Log(LogLevel.Info, "OpenFolderTests", "probe");

        Assert.Equal(OpenFolderOutcome.Ready, ResolveFolder("logs", out var path));
        Assert.NotEmpty(Directory.GetFiles(path, "log_*.txt"));
    }

    [Fact]
    public void AKnownTargetWithNoDirectoryYetIsReportedRatherThanLaunched()
    {
        using var root = new TemporaryDataRoot();

        Assert.Equal(OpenFolderOutcome.MissingDirectory, ResolveFolder("logs", out _));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("Logs")]
    [InlineData("cache")]
    [InlineData(@"C:\Windows\System32")]
    [InlineData("../../../Windows")]
    [InlineData("data; calc.exe")]
    public void AnythingOutsideTheAllowlistResolvesToNothing(string? target)
    {
        using var root = new TemporaryDataRoot();

        Assert.Equal(OpenFolderOutcome.UnknownTarget, ResolveFolder(target, out var path));
        Assert.Equal(string.Empty, path);
    }

    private static OpenFolderOutcome ResolveFolder(string? target, out string path)
        => LifecycleEndpoints.ResolveFolder(target, out path);

    private sealed class TemporaryDataRoot : IDisposable
    {
        private readonly string? _previous;

        public TemporaryDataRoot()
        {
            Path = System.IO.Path.GetFullPath(
                System.IO.Path.Combine(System.IO.Path.GetTempPath(), "mnemo-open-folder-" + Guid.NewGuid().ToString("n")));
            Directory.CreateDirectory(Path);

            _previous = Environment.GetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable);
            Environment.SetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable, Path);
        }

        public string Path { get; }

        public void Dispose()
        {
            Environment.SetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable, _previous);
            try
            {
                Directory.Delete(Path, recursive: true);
            }
            catch (IOException)
            {
            }
        }
    }
}
