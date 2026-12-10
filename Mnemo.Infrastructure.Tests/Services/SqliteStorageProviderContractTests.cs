using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Mnemo.Infrastructure.Services;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Services;

public sealed class SqliteStorageProviderContractTests
{
    [Fact]
    public async Task An_absent_key_is_a_failure_carrying_no_exception()
    {
        var path = TempDatabasePath();
        try
        {
            var provider = new SqliteStorageProvider(new TestLogger(), path);

            var result = await provider.LoadAsync<List<string>>("never_written");

            Assert.False(result.IsSuccess);
            Assert.Null(result.Exception);
        }
        finally
        {
            Delete(path);
        }
    }

    [Fact]
    public async Task A_value_that_cannot_be_read_is_a_failure_carrying_the_exception()
    {
        var path = TempDatabasePath();
        try
        {
            var provider = new SqliteStorageProvider(new TestLogger(), path);
            Assert.True((await provider.SaveAsync("shape", "a string, not a list")).IsSuccess);

            var result = await provider.LoadAsync<List<string>>("shape");

            Assert.False(result.IsSuccess);
            Assert.NotNull(result.Exception);
        }
        finally
        {
            Delete(path);
        }
    }

    [Fact]
    public async Task Saving_an_existing_key_updates_the_row_in_place()
    {
        var path = TempDatabasePath();
        try
        {
            var provider = new SqliteStorageProvider(new TestLogger(), path);
            Assert.True((await provider.SaveAsync("App.Theme", "dark")).IsSuccess);
            await StorageUpdateProbe.InstallAsync(path);

            Assert.True((await provider.SaveAsync("App.Theme", "light")).IsSuccess);

            Assert.Equal(["\"dark\""], await StorageUpdateProbe.OldValuesAsync(path, "App.Theme"));
            Assert.Equal("light", (await provider.LoadAsync<string>("App.Theme")).Value);
        }
        finally
        {
            Delete(path);
        }
    }

    private static string TempDatabasePath() =>
        Path.Combine(Path.GetTempPath(), $"mnemo_storage_{Guid.NewGuid():N}.db");

    private static void Delete(string path)
    {
        SqliteTestPools.ClearPoolFor(path);
        try
        {
            if (File.Exists(path))
                File.Delete(path);
        }
        catch (IOException)
        {
        }
    }
}
