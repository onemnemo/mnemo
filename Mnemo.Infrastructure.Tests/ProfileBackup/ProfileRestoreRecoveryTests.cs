using System.Text.Json;
using Mnemo.Infrastructure.Services.ProfileBackup;
using Mnemo.Sync.Setup;
using TestProfile = Mnemo.Infrastructure.Tests.ProfileBackup.ProfileBackupServiceTests.TestProfile;

namespace Mnemo.Infrastructure.Tests.ProfileBackup;

public sealed class ProfileRestoreRecoveryTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_staged_request_left_open_during_cleanup_never_replaces_new_edits(bool interrupted)
    {
        using var source = await TestProfile.CreateAsync("source");
        await source.SetStorageAsync("User.DisplayName", "\"Restored\"");
        var archive = Path.Combine(source.Parent, "profile.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.10.0");
        using var target = await TestProfile.CreateAsync("target");
        await target.SetStorageAsync("User.DisplayName", "\"Original\"");
        var stage = await target.Service().StageRestoreAsync(archive, "0.10.0");
        var staging = Path.Combine(target.Root, ProfileBackupService.RestoreStagingDirectoryName);
        var pending = Path.Combine(staging, ProfileBackupService.PendingRestoreFileName);
        var archiveFileName = stage.OperationId + ".mnemo-backup";
        var staged = Path.Combine(staging, archiveFileName);
        if (interrupted)
        {
            var recoveryDirectoryName = "20260911-120000-" + stage.OperationId;
            var recovery = Directory.CreateDirectory(Path.Combine(RecoveryRoot(target), recoveryDirectoryName));
            File.Move(target.DatabasePath, Path.Combine(recovery.FullName, "mnemo.db"));
            await File.WriteAllTextAsync(target.DatabasePath, "partial replacement");
            await File.WriteAllTextAsync(Path.Combine(staging, ProfileBackupService.RestoreJournalFileName),
                JsonSerializer.Serialize(new
                {
                    stage.OperationId,
                    archiveFileName,
                    recoveryDirectoryName,
                    existingTargets = new[] { "mnemo.db" },
                    phase = 1,
                }, ProfileBackupArchive.SerializerOptions));
        }

        // Windows allows a reader to prevent deletion of both inputs without preventing the restore.
        using (File.OpenRead(pending))
        using (File.OpenRead(staged))
        {
            var status = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0");
            Assert.Equal(!interrupted, status?.Success);
            Assert.Equal(interrupted ? "\"Original\"" : "\"Restored\"", await target.StoredValueAsync("User.DisplayName"));
            if (OperatingSystem.IsWindows())
            {
                Assert.True(File.Exists(pending));
                Assert.True(File.Exists(staged));
            }
        }

        await target.SetStorageAsync("User.DisplayName", "\"New edits\"");
        await target.WriteAssetAsync("images", "new.png", "new asset");
        var sync = Directory.CreateDirectory(Path.Combine(target.Root, "sync")).FullName;
        new SyncConfigStore(sync).Save(new SyncConfig { Enabled = true });
        await File.WriteAllTextAsync(SyncFiles.StatePath(sync), "new sync state");
        await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0");

        Assert.Equal("\"New edits\"", await target.StoredValueAsync("User.DisplayName"));
        Assert.Equal("new asset", await File.ReadAllTextAsync(Path.Combine(target.Root, "images", "new.png")));
        Assert.True(new SyncConfigStore(sync).Load().Enabled);
        Assert.Equal("new sync state", await File.ReadAllTextAsync(SyncFiles.StatePath(sync)));
        Assert.False(ProfileRestoreStartup.IsUnfinished(target.Root));
        Assert.False(File.Exists(pending));
        Assert.False(File.Exists(staged));
        Assert.Null(await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0"));
    }

    [Fact]
    public async Task A_failed_status_write_after_commit_retries_cleanup_without_undoing_the_restore()
    {
        using var source = await TestProfile.CreateAsync("source");
        await source.SetStorageAsync("User.DisplayName", "\"Restored\"");
        var archive = Path.Combine(source.Parent, "profile.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.10.0");
        using var target = await TestProfile.CreateAsync("target");
        await target.Service().StageRestoreAsync(archive, "0.10.0");
        var statusPath = Path.Combine(target.Root, ProfileBackupService.RestoreStagingDirectoryName, ProfileRestoreStartup.StatusFileName);
        Directory.CreateDirectory(statusPath);

        var fault = await Record.ExceptionAsync(() => ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0"));

        Assert.True(fault is IOException or UnauthorizedAccessException);
        Assert.Equal("\"Restored\"", await target.StoredValueAsync("User.DisplayName"));
        Assert.True(ProfileRestoreStartup.IsUnfinished(target.Root));
        Directory.Delete(statusPath);
        var recovered = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0");
        Assert.True(recovered?.Success);
        Assert.False(ProfileRestoreStartup.IsUnfinished(target.Root));
        Assert.Null(await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.10.0"));
        Assert.Equal("\"Restored\"", await target.StoredValueAsync("User.DisplayName"));
        Assert.Single(Directory.GetDirectories(RecoveryRoot(target)));
    }

    [Fact]
    public async Task A_second_restore_keeps_the_copy_the_first_one_made()
    {
        using var source = await TestProfile.CreateAsync("source");
        var archive = Path.Combine(source.Parent, "source.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.8.0-beta");
        using var target = await TestProfile.CreateAsync("target");
        await target.WriteAssetAsync("images", "only-here.png", "original");

        var first = await RestoreAsync(target, archive);
        var second = await RestoreAsync(target, archive);

        Assert.NotEqual(first, second);
        Assert.Equal(
            "original",
            await File.ReadAllTextAsync(Path.Combine(RecoveryRoot(target), first, "images", "only-here.png")));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), second)));
    }

    [Fact]
    public async Task A_fourth_restore_removes_only_the_oldest_copy()
    {
        using var source = await TestProfile.CreateAsync("source");
        var archive = Path.Combine(source.Parent, "source.mnemo-backup");
        await source.Service().CreateAsync(archive, "0.8.0-beta");
        using var target = await TestProfile.CreateAsync("target");
        var now = DateTimeOffset.UtcNow;
        var earlier = new[] { 3, 2, 1 }.Select(hours => MakeRecovery(target, now.AddHours(-hours))).ToArray();
        var foreign = Path.Combine(RecoveryRoot(target), "copied-by-hand");
        Directory.CreateDirectory(foreign);

        var latest = await RestoreAsync(target, archive);

        Assert.False(Directory.Exists(Path.Combine(RecoveryRoot(target), earlier[0])));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), earlier[1])));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), earlier[2])));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), latest)));
        Assert.True(Directory.Exists(foreign));
    }

    [Fact]
    public async Task Age_removes_old_copies_but_never_the_newest()
    {
        using var target = await TestProfile.CreateAsync("target");
        var now = DateTimeOffset.UtcNow;
        var ancient = MakeRecovery(target, now.AddDays(-90));
        var newest = MakeRecovery(target, now.AddDays(-60));

        ProfileRestoreStartup.PruneRecoveriesAt(target.Root, newest, now);

        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), newest)));
        Assert.False(Directory.Exists(Path.Combine(RecoveryRoot(target), ancient)));
    }

    [Fact]
    public async Task A_copy_inside_the_lifetime_survives_beside_the_newest()
    {
        using var target = await TestProfile.CreateAsync("target");
        var now = DateTimeOffset.UtcNow;
        var recent = MakeRecovery(target, now.AddDays(-29));
        var expired = MakeRecovery(target, now.AddDays(-31));
        var newest = MakeRecovery(target, now);

        ProfileRestoreStartup.PruneRecoveriesAt(target.Root, newest, now);

        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), recent)));
        Assert.False(Directory.Exists(Path.Combine(RecoveryRoot(target), expired)));
    }

    [Fact]
    public async Task Empty_folders_from_failed_restores_do_not_push_out_a_real_copy()
    {
        using var target = await TestProfile.CreateAsync("target");
        var now = DateTimeOffset.UtcNow;
        var good = MakeRecovery(target, now.AddHours(-4));
        var failedOnce = MakeRecovery(target, now.AddHours(-3), holdsCopy: false);
        var failedTwice = MakeRecovery(target, now.AddHours(-2), holdsCopy: false);
        var latest = MakeRecovery(target, now.AddHours(-1));
        await File.WriteAllTextAsync(Path.Combine(RecoveryRoot(target), failedTwice, "note.txt"), "left by hand");

        ProfileRestoreStartup.PruneRecoveriesAt(target.Root, latest, now);

        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), good)));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), failedOnce)));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), failedTwice)));
    }

    [Fact]
    public async Task The_copy_just_written_is_kept_even_when_its_stamp_is_not_the_newest()
    {
        using var target = await TestProfile.CreateAsync("target");
        var now = DateTimeOffset.UtcNow;
        var justWritten = MakeRecovery(target, now.AddHours(-5));
        var newer = new[] { 3, 2, 1 }.Select(hours => MakeRecovery(target, now.AddHours(-hours))).ToArray();

        ProfileRestoreStartup.PruneRecoveriesAt(target.Root, justWritten, now);

        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), justWritten)));
        Assert.False(Directory.Exists(Path.Combine(RecoveryRoot(target), newer[0])));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), newer[1])));
        Assert.True(Directory.Exists(Path.Combine(RecoveryRoot(target), newer[2])));
    }

    private static async Task<string> RestoreAsync(TestProfile target, string archive)
    {
        await target.Service().StageRestoreAsync(archive, "0.8.0-beta");
        var status = await ProfileRestoreStartup.ApplyPendingAsync(target.Root, "0.8.0-beta");
        Assert.True(status?.Success);
        return status!.RecoveryDirectoryName!;
    }

    private static string MakeRecovery(TestProfile target, DateTimeOffset stamp, bool holdsCopy = true)
    {
        var name = $"{stamp.UtcDateTime:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}";
        var path = Path.Combine(RecoveryRoot(target), name);
        Directory.CreateDirectory(path);
        if (holdsCopy)
            File.WriteAllText(Path.Combine(path, "mnemo.db"), "profile copy");
        return name;
    }

    private static string RecoveryRoot(TestProfile target) =>
        Path.Combine(target.Root, ProfileRestoreStartup.RecoveryDirectoryName);
}
