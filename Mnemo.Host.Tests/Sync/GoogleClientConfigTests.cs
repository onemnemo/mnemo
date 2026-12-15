using Mnemo.Host.Sync;

namespace Mnemo.Host.Tests.Sync;

public sealed class GoogleClientConfigTests
{
    [Fact]
    public void A_named_client_file_is_read_and_its_secret_never_printed()
    {
        var path = Path.Combine(Path.GetTempPath(), "mnemo-oauth-" + Guid.NewGuid().ToString("N") + ".json");
        File.WriteAllText(path, """{"installed":{"client_id":"id-1","client_secret":"secret-1"}}""");
        try
        {
            var client = GoogleClientConfig.Resolve(path);

            Assert.Equal("id-1", client!.ClientId);
            Assert.DoesNotContain("secret-1", client.ToString(), StringComparison.Ordinal);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void A_build_with_no_file_and_no_embedded_client_has_none()
    {
        Assert.Null(GoogleClientConfig.Resolve(" ", typeof(GoogleClientConfigTests).Assembly));
    }
}
