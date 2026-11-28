using Mnemo.Sync.Setup;

namespace Mnemo.Sync.Tests;

public sealed class AtomicFileTests : IDisposable
{
    private readonly string _directory = Directory.CreateTempSubdirectory("mnemo-atomic-").FullName;

    public void Dispose() => Directory.Delete(_directory, recursive: true);

    [Fact]
    public void A_saved_config_replaces_the_old_one_and_a_failed_save_leaves_no_file_behind()
    {
        var store = new SyncConfigStore(_directory);
        store.Save(new SyncConfig { Enabled = true });
        store.Save(new SyncConfig { UserPaused = true });
        Assert.True(store.Load() is { Enabled: false, UserPaused: true });
        Assert.Equal([SyncFiles.ConfigFileName], Directory.GetFiles(_directory).Select(Path.GetFileName));

        var blocked = Path.Combine(_directory, "blocked");
        Directory.CreateDirectory(Path.Combine(blocked, SyncFiles.ConfigFileName));

        Assert.ThrowsAny<Exception>(() => new SyncConfigStore(blocked).Save(new SyncConfig()));

        Assert.Empty(Directory.GetFiles(blocked));
    }
}
