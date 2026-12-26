using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.ProfileBackup;
using TestProfile = Mnemo.Infrastructure.Tests.ProfileBackup.ProfileBackupServiceTests.TestProfile;

namespace Mnemo.Infrastructure.Tests.ProfileBackup;

public sealed class ProfileBackupConsistencyTests
{
    [Fact]
    public async Task An_avatar_replaced_before_the_setting_changes_cannot_leave_a_broken_backup()
    {
        using var profile = await TestProfile.CreateAsync();
        await profile.SetStorageAsync("User.ProfilePicture", "\"profile-asset:old.png\"");
        await profile.WriteAssetAsync("avatar", "new.png", "replacement");
        var archive = Path.Combine(profile.Parent, "profile.mnemo-backup");
        await File.WriteAllTextAsync(archive, "previous backup");

        var error = await Assert.ThrowsAsync<ProfileBackupException>(() =>
            profile.Service().CreateAsync(archive, "0.10.0"));

        Assert.Equal("backup_failed", error.Code);
        Assert.Equal("previous backup", await File.ReadAllTextAsync(archive));
    }

    [Fact]
    public async Task A_note_image_removed_after_the_snapshot_cannot_be_silently_excluded()
    {
        using var profile = await TestProfile.CreateAsync();
        await profile.WriteAssetAsync("note-assets", "note.png", "referenced");
        var archive = Path.Combine(profile.Parent, "profile.mnemo-backup");
        var service = profile.Service(checkpoint: stage =>
        {
            if (stage == ProfileBackupService.BackupCheckpoint.DatabaseCaptured)
                File.Delete(Path.Combine(profile.Root, "note-assets", "note.png"));
        });

        var error = await Assert.ThrowsAsync<ProfileBackupException>(() =>
            service.CreateAsync(archive, "0.10.0"));

        Assert.Equal("backup_failed", error.Code);
        Assert.False(File.Exists(archive));
    }
}
