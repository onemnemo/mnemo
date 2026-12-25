using System.Text.Json;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Sync.Setup;
using TestProfile = Mnemo.Infrastructure.Tests.ProfileBackup.ProfileBackupServiceTests.TestProfile;

namespace Mnemo.Infrastructure.Tests.ProfileBackup;

public sealed class ProfileRestoreSyncResetTests
{
    [Fact]
    public async Task A_finished_restore_turns_sync_off_and_drops_its_bookkeeping()
    {
        using var source = await TestProfile.CreateAsync("source");
        var archive = Path.Combine(source.Parent, "source.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.8.0-beta");
        using var target = await TestProfile.CreateAsync("target");
        var sync = await SeedSyncAsync(target.Root);

        await target.Service().StageRestoreAsync(archive, "0.8.0-beta");
        var status = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");

        Assert.True(status?.Success);
        await AssertResetAsync(sync);
    }

    [Fact]
    public async Task A_restore_committed_before_a_crash_is_reset_on_the_next_start_and_twice_is_harmless()
    {
        using var target = await TestProfile.CreateAsync("target");
        var sync = await SeedSyncAsync(target.Root);
        var operationId = Guid.NewGuid().ToString("N");
        var staging = Path.Combine(target.Root, ProfileBackupService.RestoreStagingDirectoryName);
        Directory.CreateDirectory(staging);
        Directory.CreateDirectory(Path.Combine(target.Root, ProfileRestoreStartup.RecoveryDirectoryName, "20260911-120000-" + operationId));
        var journal = Path.Combine(staging, ProfileBackupService.RestoreJournalFileName);
        await File.WriteAllTextAsync(
            journal,
            JsonSerializer.Serialize(
                new
                {
                    operationId,
                    archiveFileName = operationId + ".mnemo-backup",
                    recoveryDirectoryName = "20260911-120000-" + operationId,
                    existingTargets = new[] { "mnemo.db" },
                    phase = 2,
                },
                ProfileBackupArchive.SerializerOptions));

        var status = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");

        Assert.True(status?.Success);
        Assert.False(File.Exists(journal));
        await AssertResetAsync(sync);

        await SyncRestoreReset.ApplyAsync(sync, SyncFiles.CreateSecretStore(sync));
        await AssertResetAsync(sync);
    }

    [Fact]
    public async Task A_state_file_that_cannot_be_deleted_still_leaves_sync_off_and_marks_the_reset_unfinished()
    {
        // Only Windows refuses to delete a file that is open.
        if (!OperatingSystem.IsWindows())
            return;

        using var target = await TestProfile.CreateAsync("target");
        var sync = await SeedSyncAsync(target.Root);
        var held = new FileStream(SyncFiles.StatePath(sync), FileMode.Open, FileAccess.Read, FileShare.None);
        try
        {
            await Assert.ThrowsAsync<IOException>(() => SyncRestoreReset.ApplyAsync(sync, null));

            var config = new SyncConfigStore(sync).Load();
            Assert.False(config.Enabled);
            Assert.Equal(SyncConfig.TurnedOffRestored, config.TurnedOffReason);
            Assert.True(SyncRestoreReset.IsPending(sync));
        }
        finally
        {
            held.Dispose();
        }

        await SyncRestoreReset.ApplyAsync(sync, SyncFiles.CreateSecretStore(sync));
        Assert.False(SyncRestoreReset.IsPending(sync));
        await AssertResetAsync(sync);
    }

    [Fact]
    public async Task A_config_that_cannot_be_replaced_leaves_the_marker()
    {
        // Only Windows refuses to replace a file that is open.
        if (!OperatingSystem.IsWindows())
            return;

        using var target = await TestProfile.CreateAsync("target");
        var sync = await SeedSyncAsync(target.Root);
        foreach (var share in new[] { FileShare.Read, FileShare.None })
        {
            using (new FileStream(Path.Combine(sync, SyncFiles.ConfigFileName), FileMode.Open, FileAccess.Read, share))
            {
                var error = await Record.ExceptionAsync(() => SyncRestoreReset.ApplyAsync(sync, null));
                Assert.True(error is IOException or UnauthorizedAccessException, error?.ToString());
            }

            Assert.True(SyncRestoreReset.IsPending(sync));
            Assert.True(File.Exists(SyncFiles.StatePath(sync)));
        }

        await SyncRestoreReset.ApplyAsync(sync, SyncFiles.CreateSecretStore(sync));
        await AssertResetAsync(sync);
    }

    [Fact]
    public async Task A_restore_that_cannot_write_the_marker_stays_unfinished_until_a_later_start_can()
    {
        using var source = await TestProfile.CreateAsync("source");
        var archive = Path.Combine(source.Parent, "source.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.8.0-beta");
        using var target = await TestProfile.CreateAsync("target");
        var sync = await SeedSyncAsync(target.Root);
        // A folder with the name of the marker makes the write fail on every platform.
        var marker = Directory.CreateDirectory(Path.Combine(sync, SyncRestoreReset.PendingMarkerName));

        await target.Service().StageRestoreAsync(archive, "0.8.0-beta");
        var first = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");
        Assert.True(first?.Success);
        Assert.True(ProfileRestoreStartup.IsUnfinished(target.Root));

        var second = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");
        Assert.True(second?.Success);
        Assert.True(ProfileRestoreStartup.IsUnfinished(target.Root));

        marker.Delete();
        await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");
        Assert.False(ProfileRestoreStartup.IsUnfinished(target.Root));
        await AssertResetAsync(sync);
    }

    [Fact]
    public async Task A_profile_that_never_synced_gets_no_sync_config()
    {
        var root = Path.Combine(Path.GetTempPath(), "mnemo-sync-reset-" + Guid.NewGuid().ToString("N"));
        try
        {
            await SyncRestoreReset.ApplyAsync(root, null);

            Assert.False(File.Exists(Path.Combine(root, SyncFiles.ConfigFileName)));
        }
        finally
        {
            if (Directory.Exists(root))
                Directory.Delete(root, recursive: true);
        }
    }

    private static async Task<string> SeedSyncAsync(string root)
    {
        var sync = Path.Combine(root, "sync");
        Directory.CreateDirectory(sync);
        foreach (var path in SyncFiles.StateFiles(sync))
            await File.WriteAllTextAsync(path, "state");
        new SyncConfigStore(sync).Save(new SyncConfig { Enabled = true });
        if (SyncFiles.CreateSecretStore(sync) is { } secrets)
            await secrets.SetAsync(SyncFiles.RingSecretKey, "ring", default);
        return sync;
    }

    private static async Task AssertResetAsync(string sync)
    {
        foreach (var path in SyncFiles.StateFiles(sync))
            Assert.False(File.Exists(path), path);
        Assert.False(SyncRestoreReset.IsPending(sync));
        var config = new SyncConfigStore(sync).Load();
        Assert.False(config.Enabled);
        Assert.Equal(SyncConfig.TurnedOffRestored, config.TurnedOffReason);
        if (SyncFiles.CreateSecretStore(sync) is { } secrets)
            Assert.Null(await secrets.GetAsync(SyncFiles.RingSecretKey, default));
    }
}
