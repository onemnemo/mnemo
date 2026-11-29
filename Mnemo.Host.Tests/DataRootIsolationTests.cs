using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Tests;

[Collection(DataRootCollection.Name)]
public sealed class DataRootIsolationTests
{
    [Fact]
    public void The_data_root_resolves_inside_the_directory_this_assembly_owns()
    {
        Assert.Equal(TestDataRoot.Root, MnemoAppPaths.GetLocalUserDataRoot());
        Assert.StartsWith(TestDataRoot.Root, MnemoAppPaths.GetImagesDirectory(), StringComparison.Ordinal);
        Assert.StartsWith(TestDataRoot.Root, MnemoAppPaths.GetLogsDirectory(), StringComparison.Ordinal);
    }

    [Fact]
    public void The_installed_profile_gains_nothing_while_the_suite_runs()
    {
        var additions = TestDataRoot.FindInstalledProfileAdditions();

        Assert.True(
            additions.Count == 0,
            $"A test wrote into the profile an installed app reads ({TestDataRoot.InstalledProfileRoot}). "
                + "Give the code under test a directory the test owns instead of letting it resolve "
                + "the data root for itself:"
                + Environment.NewLine
                + string.Join(Environment.NewLine, additions));
    }
}
