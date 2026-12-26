using System.Globalization;
using System.Text.Json;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Sync.Setup;

namespace Mnemo.Infrastructure.Services.ProfileBackup;

/// <summary>Runs before dependency injection opens the database. The journal rolls back an interrupted replacement on the next launch.</summary>
public static class ProfileRestoreStartup
{
    public const string RecoveryDirectoryName = "restore-recovery";
    public const string StatusFileName = "restore-status.json";
    private static readonly TimeSpan PendingLifetime = TimeSpan.FromHours(24);
    internal const int RecoveryCopiesKept = 3;
    internal static readonly TimeSpan RecoveryCopyLifetime = TimeSpan.FromDays(30);
    private const string LogCategory = "ProfileRestore";

    public static async Task<RestoreStatus?> ApplyPendingAsync(
        string dataRoot,
        string currentAppVersion,
        ILoggerService? logger = null,
        bool allowProfileReplacement = true,
        CancellationToken cancellationToken = default)
    {
        logger ??= DiscardLogger.Instance;
        var root = Path.GetFullPath(dataRoot);
        var staging = Path.Combine(root, ProfileBackupService.RestoreStagingDirectoryName);
        var journalPath = Path.Combine(staging, ProfileBackupService.RestoreJournalFileName);
        if (File.Exists(journalPath))
        {
            if (!allowProfileReplacement)
            {
                throw new InvalidOperationException(
                    $"Mnemo cannot recover the interrupted restore in '{Path.Combine(root, RecoveryDirectoryName)}' while another instance is running.");
            }

            var recoveryStatus = await RecoverInterruptedAsync(root, staging, journalPath, logger, cancellationToken)
                .ConfigureAwait(false);
            if (recoveryStatus is not null)
                return recoveryStatus;
        }

        var pendingPath = Path.Combine(staging, ProfileBackupService.PendingRestoreFileName);
        if (!File.Exists(pendingPath))
            return null;

        ProfileBackupService.PendingRestore pending;
        try
        {
            pending = JsonSerializer.Deserialize<ProfileBackupService.PendingRestore>(
                await File.ReadAllTextAsync(pendingPath, cancellationToken).ConfigureAwait(false),
                ProfileBackupArchive.SerializerOptions)
                ?? throw new InvalidDataException("The pending restore request is empty.");
            ValidatePending(pending);
            if (DateTimeOffset.UtcNow - pending.StagedAtUtc > PendingLifetime)
                throw new InvalidDataException("The pending restore request expired before it could be applied.");
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException or IOException or UnauthorizedAccessException)
        {
            ProfileBackupService.TryDeleteFile(pendingPath, logger);
            CleanupStagingArtifacts(staging, logger);
            return await RecordFailureAsync(staging, null, "restore_request_invalid", ex, logger, cancellationToken)
                .ConfigureAwait(false);
        }

        var archivePath = Path.Combine(staging, pending.ArchiveFileName);
        if (!allowProfileReplacement)
        {
            ProfileBackupService.TryDeleteFile(pendingPath, logger);
            ProfileBackupService.TryDeleteFile(archivePath, logger);
            return await RecordFailureAsync(
                    staging,
                    null,
                    "restore_instance_running",
                    new InvalidOperationException("Another Mnemo instance was using this data folder."),
                    logger,
                    cancellationToken)
                .ConfigureAwait(false);
        }

        var extraction = Path.Combine(staging, "apply-" + pending.OperationId);
        var recoveryName = $"{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss}-{pending.OperationId}";
        var recovery = Path.Combine(root, RecoveryDirectoryName, recoveryName);
        RestoreJournal? journal = null;

        try
        {
            ProfileBackupService.TryDeleteDirectory(extraction, logger);
            Directory.CreateDirectory(extraction);
            var manifest = await ProfileBackupArchive.ValidateAsync(
                archivePath,
                currentAppVersion,
                extractionDirectory: extraction,
                cancellationToken: cancellationToken).ConfigureAwait(false);
            var restoredDatabase = Path.Combine(extraction, ProfileBackupArchive.DatabasePath);
            await ProfileBackupDatabase.ValidateAsync(restoredDatabase, cancellationToken).ConfigureAwait(false);
            await ProfileBackupDatabase.MarkOnboardingCompletedAsync(restoredDatabase, cancellationToken)
                .ConfigureAwait(false);
            await ProfileBackupDatabase.MarkWhatsNewSeenAsync(restoredDatabase, currentAppVersion, cancellationToken)
                .ConfigureAwait(false);

            Directory.CreateDirectory(recovery);
            var existing = ExistingTargets(root).ToArray();
            journal = new RestoreJournal(
                pending.OperationId,
                pending.ArchiveFileName,
                recoveryName,
                existing,
                RestorePhase.Prepared,
                manifest.CreatedAtUtc,
                manifest.CreatedByAppVersion);
            await WriteJournalAsync(journalPath, journal, cancellationToken).ConfigureAwait(false);

            journal = journal with { Phase = RestorePhase.Installing };
            await WriteJournalAsync(journalPath, journal, cancellationToken).ConfigureAwait(false);
            MoveCurrentToRecovery(root, recovery, existing);
            InstallExtracted(root, extraction);

            journal = journal with { Phase = RestorePhase.Committed };
            await WriteJournalAsync(journalPath, journal, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            if (journal is not null)
            {
                try
                {
                    await RollbackOnceAsync(root, recovery, journalPath, journal).ConfigureAwait(false);
                }
                catch (Exception rollbackException)
                {
                    logger.Critical(LogCategory, $"Restore rollback failed. Recovery directory: {recovery}", rollbackException);
                    throw new InvalidOperationException(
                        $"Mnemo could not roll back the profile restore. Recovery directory: {recovery}",
                        new AggregateException(ex, rollbackException));
                }
            }

            var requestRemoved = ProfileBackupService.TryDeleteFile(pendingPath, logger);
            ProfileBackupService.TryDeleteFile(archivePath, logger);
            ProfileBackupService.TryDeleteDirectory(extraction, logger);
            if (journal is not null && requestRemoved)
                ProfileBackupService.TryDeleteFile(journalPath, logger);
            return await RecordFailureAsync(
                    staging, recoveryName, "restore_failed", ex, logger, cancellationToken)
                .ConfigureAwait(false);
        }

        // Sync reset cannot be undone. After the commit a cleanup failure must leave the new profile installed.
        return await FinishRestoreAsync(root, staging, journalPath, journal, logger, cancellationToken).ConfigureAwait(false);
    }

    public static RestoreStatus? ReadStatus(string dataRoot)
    {
        var path = Path.Combine(dataRoot, ProfileBackupService.RestoreStagingDirectoryName, StatusFileName);
        if (!File.Exists(path))
            return null;
        try
        {
            return JsonSerializer.Deserialize<RestoreStatus>(File.ReadAllText(path), ProfileBackupArchive.SerializerOptions);
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    public static RestoreStatus? ConsumeStatus(string dataRoot, ILoggerService logger)
    {
        var path = Path.Combine(dataRoot, ProfileBackupService.RestoreStagingDirectoryName, StatusFileName);
        var status = ReadStatus(dataRoot);
        if (File.Exists(path))
            ProfileBackupService.TryDeleteFile(path, logger);
        return status;
    }

    private static async Task<RestoreStatus?> RecoverInterruptedAsync(
        string root,
        string staging,
        string journalPath,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        RestoreJournal journal;
        try
        {
            journal = JsonSerializer.Deserialize<RestoreJournal>(
                await File.ReadAllTextAsync(journalPath, cancellationToken).ConfigureAwait(false),
                ProfileBackupArchive.SerializerOptions)
                ?? throw new InvalidDataException("The restore recovery journal is empty.");
            ValidateJournal(journal);
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException or IOException or UnauthorizedAccessException)
        {
            // Without the journal nobody knows which files moved, so a profile that was already being swapped stays as it is.
            if (MovedRecoveryFor(root, staging) is { } moved)
            {
                logger.Critical(LogCategory, $"The restore journal is unreadable and the restore had moved files. Recovery directory: {moved}", ex);
                throw new InvalidOperationException(
                    $"Mnemo could not read the record of an interrupted profile restore. The files from before the restore are in {moved}. Mnemo will not start until {journalPath} is removed.", ex);
            }

            QuarantineJournal(journalPath, logger);
            ProfileBackupService.TryDeleteFile(
                Path.Combine(staging, ProfileBackupService.PendingRestoreFileName), logger);
            CleanupStagingArtifacts(staging, logger);
            return await RecordFailureAsync(
                    staging, null, "restore_journal_invalid", ex, logger, cancellationToken)
                .ConfigureAwait(false);
        }

        return await FinishRestoreAsync(root, staging, journalPath, journal, logger, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<RestoreStatus> FinishRestoreAsync(
        string root,
        string staging,
        string journalPath,
        RestoreJournal journal,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        RestoreStatus status;
        var syncSettled = true;
        if (journal.Phase is RestorePhase.Committed or RestorePhase.SyncSettled)
        {
            status = new RestoreStatus(
                true,
                "restore_complete",
                journal.RecoveryDirectoryName,
                null,
                journal.BackupCreatedAtUtc,
                journal.BackupAppVersion);
            if (journal.Phase == RestorePhase.Committed)
            {
                syncSettled = await ResetSyncAsync(root, logger, cancellationToken).ConfigureAwait(false);
                if (syncSettled)
                {
                    await WriteJournalAsync(journalPath, journal with { Phase = RestorePhase.SyncSettled }, CancellationToken.None)
                        .ConfigureAwait(false);
                }
            }
        }
        else
        {
            var recovery = Path.Combine(root, RecoveryDirectoryName, journal.RecoveryDirectoryName);
            try
            {
                await RollbackOnceAsync(root, recovery, journalPath, journal).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                logger.Critical(LogCategory, $"Interrupted restore rollback failed. Recovery directory: {recovery}", ex);
                throw new InvalidOperationException(
                    $"Mnemo could not recover an interrupted profile restore. Recovery directory: {recovery}", ex);
            }

            status = new RestoreStatus(
                false,
                "restore_interrupted_rolled_back",
                journal.RecoveryDirectoryName,
                "An interrupted restore was rolled back.");
            logger.Warning(LogCategory, $"Rolled back interrupted restore {journal.OperationId}.");
        }

        // A remaining request without its journal would install the archive again at the next launch.
        var requestRemoved = ProfileBackupService.TryDeleteFile(
            Path.Combine(staging, ProfileBackupService.PendingRestoreFileName), logger);
        ProfileBackupService.TryDeleteFile(Path.Combine(staging, journal.ArchiveFileName), logger);
        ProfileBackupService.TryDeleteDirectory(Path.Combine(staging, "apply-" + journal.OperationId), logger);
        await WriteStatusAsync(staging, status, cancellationToken).ConfigureAwait(false);
        if (syncSettled && requestRemoved)
            ProfileBackupService.TryDeleteFile(journalPath, logger);
        if (status.Success)
        {
            PruneRecoveries(root, journal.RecoveryDirectoryName, logger);
            logger.Info(LogCategory, $"Restored the profile and retained recovery copy {journal.RecoveryDirectoryName}.");
        }
        return status;
    }

    /// <summary>The pending request names the running operation. Without it, a staged archive or apply folder names one that may not have committed.</summary>
    private static string? MovedRecoveryFor(string root, string staging)
    {
        var recoveries = Path.Combine(root, RecoveryDirectoryName);
        if (!Directory.Exists(staging) || !Directory.Exists(recoveries))
            return null;

        IEnumerable<string> operations = PendingOperationId(staging) is { } pending
            ? [pending]
            : Directory.EnumerateFiles(staging, "*.mnemo-backup")
                .Select(path => Path.GetFileNameWithoutExtension(path))
                .Concat(Directory.EnumerateDirectories(staging, "apply-*")
                    .Select(path => Path.GetFileName(path)["apply-".Length..]))
                .Where(ProfileBackupService.IsOperationId)
                .Distinct(StringComparer.Ordinal);
        foreach (var operationId in operations)
        {
            foreach (var recovery in Directory.EnumerateDirectories(recoveries, "*-" + operationId))
            {
                if (Directory.EnumerateFileSystemEntries(recovery).Any())
                    return recovery;
            }
        }

        return null;
    }

    private static string? PendingOperationId(string staging)
    {
        try
        {
            var pending = JsonSerializer.Deserialize<ProfileBackupService.PendingRestore>(
                File.ReadAllText(Path.Combine(staging, ProfileBackupService.PendingRestoreFileName)),
                ProfileBackupArchive.SerializerOptions);
            return ProfileBackupService.IsOperationId(pending?.OperationId) ? pending!.OperationId : null;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// True while a restore journal exists. The database may then be newer or older than what sync last recorded.
    /// Sync must not run.
    /// </summary>
    public static bool IsUnfinished(string dataRoot) =>
        File.Exists(Path.Combine(dataRoot, ProfileBackupService.RestoreStagingDirectoryName, ProfileBackupService.RestoreJournalFileName));

    /// <summary>
    /// A reset marker lets sync finish the reset on startup. If the marker could not be written,
    /// keep the committed phase so sync stays off and the next startup retries the reset.
    /// </summary>
    private static async Task<bool> ResetSyncAsync(string root, ILoggerService logger, CancellationToken cancellationToken)
    {
        var syncDirectory = Path.Combine(root, Mnemo.Infrastructure.Common.MnemoAppPaths.SyncDirectoryName);
        try
        {
            await SyncRestoreReset.ApplyAsync(syncDirectory, SyncFiles.CreateSecretStore(syncDirectory), cancellationToken)
                .ConfigureAwait(false);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.Cryptography.CryptographicException)
        {
            logger.Error(LogCategory, $"Could not turn sync off after the restore. Sync folder: {syncDirectory}", ex);
            return SyncRestoreReset.IsPending(syncDirectory);
        }
    }

    private static IEnumerable<string> ExistingTargets(string root)
    {
        foreach (var file in new[] { "mnemo.db", "mnemo.db-wal", "mnemo.db-shm" })
        {
            if (File.Exists(Path.Combine(root, file)))
                yield return file;
        }
        foreach (var directory in ProfileBackupService.ManagedDirectoryNames)
        {
            if (Directory.Exists(Path.Combine(root, directory)))
                yield return directory;
        }
    }

    private static void MoveCurrentToRecovery(string root, string recovery, IReadOnlyList<string> existing)
    {
        foreach (var name in existing)
        {
            var source = Path.Combine(root, name);
            var destination = Path.Combine(recovery, name);
            if (File.Exists(source))
                File.Move(source, destination);
            else if (Directory.Exists(source))
                Directory.Move(source, destination);
        }
    }

    private static void InstallExtracted(string root, string extraction)
    {
        File.Move(Path.Combine(extraction, ProfileBackupArchive.DatabasePath), Path.Combine(root, "mnemo.db"));
        var assets = Path.Combine(extraction, "assets");
        foreach (var name in ProfileBackupService.ManagedDirectoryNames)
        {
            var source = Path.Combine(assets, name);
            if (Directory.Exists(source))
                Directory.Move(source, Path.Combine(root, name));
        }
    }

    private static async Task RollbackOnceAsync(string root, string recovery, string journalPath, RestoreJournal journal)
    {
        if (journal.Phase == RestorePhase.RolledBack)
            return;

        Rollback(root, recovery, journal.ExistingTargets);
        // Repeating rollback after the profile reopens would remove any newly created asset directories.
        await WriteJournalAsync(journalPath, journal with { Phase = RestorePhase.RolledBack }, CancellationToken.None)
            .ConfigureAwait(false);
    }

    private static void Rollback(string root, string recovery, IReadOnlyList<string> existing)
    {
        var original = new HashSet<string>(existing, StringComparer.Ordinal);
        foreach (var target in new[] { "mnemo.db", "mnemo.db-wal", "mnemo.db-shm" }
                     .Concat(ProfileBackupService.ManagedDirectoryNames))
        {
            var current = Path.Combine(root, target);
            var saved = Path.Combine(recovery, target);
            if (!original.Contains(target))
            {
                if (File.Exists(current)) File.Delete(current);
                else if (Directory.Exists(current)) Directory.Delete(current, recursive: true);
                continue;
            }

            if (File.Exists(saved) || Directory.Exists(saved))
            {
                if (File.Exists(current)) File.Delete(current);
                else if (Directory.Exists(current)) Directory.Delete(current, recursive: true);
                if (File.Exists(saved)) File.Move(saved, current);
                else Directory.Move(saved, current);
                continue;
            }

            if (!File.Exists(current) && !Directory.Exists(current))
                throw new InvalidDataException($"The restore recovery copy is missing '{target}'.");
        }

        // A handle held on the emptied folder must not turn a finished rollback into a failed one.
        try
        {
            if (Directory.Exists(recovery) && !Directory.EnumerateFileSystemEntries(recovery).Any())
                Directory.Delete(recovery);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }

    private static void ValidatePending(ProfileBackupService.PendingRestore pending)
    {
        if (!ProfileBackupService.IsOperationId(pending.OperationId) ||
            pending.StagedAtUtc == default || pending.StagedAtUtc > DateTimeOffset.UtcNow.AddMinutes(5) ||
            Path.GetFileName(pending.ArchiveFileName) != pending.ArchiveFileName ||
            pending.ArchiveFileName != pending.OperationId + ".mnemo-backup")
        {
            throw new InvalidDataException("The pending restore request is malformed.");
        }
    }

    private static void ValidateJournal(RestoreJournal journal)
    {
        var allowedTargets = new HashSet<string>(
            new[] { "mnemo.db", "mnemo.db-wal", "mnemo.db-shm" }
                .Concat(ProfileBackupService.ManagedDirectoryNames),
            StringComparer.Ordinal);
        if (!ProfileBackupService.IsOperationId(journal.OperationId) ||
            Path.GetFileName(journal.ArchiveFileName) != journal.ArchiveFileName ||
            journal.ArchiveFileName != journal.OperationId + ".mnemo-backup" ||
            string.IsNullOrWhiteSpace(journal.RecoveryDirectoryName) ||
            journal.RecoveryDirectoryName is "." or ".." ||
            Path.GetFileName(journal.RecoveryDirectoryName) != journal.RecoveryDirectoryName ||
            !journal.RecoveryDirectoryName.EndsWith("-" + journal.OperationId, StringComparison.Ordinal) ||
            journal.ExistingTargets is null ||
            journal.ExistingTargets.Distinct(StringComparer.Ordinal).Count() != journal.ExistingTargets.Count ||
            journal.ExistingTargets.Any(name => !allowedTargets.Contains(name)) ||
            !Enum.IsDefined(journal.Phase))
        {
            throw new InvalidDataException("The restore recovery journal is malformed.");
        }
    }

    private static void QuarantineJournal(string path, ILoggerService logger)
    {
        var quarantine = Path.Combine(
            Path.GetDirectoryName(path)!, $"operation.invalid-{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}.json");
        try
        {
            File.Move(path, quarantine);
            logger.Error(LogCategory, $"Quarantined an unreadable restore journal at {quarantine}.");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger.Error(LogCategory, $"Could not quarantine the unreadable restore journal at {path}.", ex);
        }
    }

    /// <summary>Keeps the newest copies and drops those past their lifetime. Never removes the copy just written.</summary>
    private static void PruneRecoveries(string root, string keep, ILoggerService logger, DateTimeOffset? now = null)
    {
        var directory = Path.Combine(root, RecoveryDirectoryName);
        if (!Directory.Exists(directory))
            return;
        var cutoff = (now ?? DateTimeOffset.UtcNow) - RecoveryCopyLifetime;
        var older = Directory.EnumerateDirectories(directory)
            .Select(path => (Path: path, Stamp: RecoveryStamp(Path.GetFileName(path))))
            .Where(entry => entry.Stamp is not null &&
                !string.Equals(Path.GetFileName(entry.Path), keep, StringComparison.Ordinal) &&
                HoldsProfileCopy(entry.Path))
            .OrderByDescending(entry => entry.Stamp)
            .ThenByDescending(entry => Path.GetFileName(entry.Path), StringComparer.Ordinal)
            .ToArray();
        for (var i = 0; i < older.Length; i++)
        {
            if (i + 1 >= RecoveryCopiesKept || older[i].Stamp < cutoff)
                ProfileBackupService.TryDeleteDirectory(older[i].Path, logger);
        }
    }

    // A failed restore can leave an empty folder and ranking it would evict a real copy.
    private static bool HoldsProfileCopy(string recovery) =>
        File.Exists(Path.Combine(recovery, "mnemo.db")) ||
        ProfileBackupService.ManagedDirectoryNames.Any(name => Directory.Exists(Path.Combine(recovery, name)));

    internal static void PruneRecoveriesAt(string root, string keep, DateTimeOffset now) =>
        PruneRecoveries(root, keep, DiscardLogger.Instance, now);

    private static DateTimeOffset? RecoveryStamp(string name)
    {
        var parts = name.Split('-');
        if (parts.Length != 3 || !ProfileBackupService.IsOperationId(parts[2]))
            return null;
        return DateTimeOffset.TryParseExact(
            parts[0] + parts[1], "yyyyMMddHHmmss", CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var stamp)
            ? stamp
            : null;
    }

    private static void CleanupStagingArtifacts(string staging, ILoggerService logger)
    {
        foreach (var path in Directory.EnumerateFiles(staging, "*.mnemo-backup"))
            ProfileBackupService.TryDeleteFile(path, logger);
        foreach (var path in Directory.EnumerateFiles(staging, "*.part"))
            ProfileBackupService.TryDeleteFile(path, logger);
        foreach (var path in Directory.EnumerateDirectories(staging, "apply-*"))
            ProfileBackupService.TryDeleteDirectory(path, logger);
    }

    private static async Task<RestoreStatus> RecordFailureAsync(
        string staging,
        string? recoveryName,
        string code,
        Exception error,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        var status = new RestoreStatus(false, code, recoveryName, error.Message);
        await WriteStatusAsync(staging, status, cancellationToken).ConfigureAwait(false);
        logger.Error(LogCategory, $"Profile restore failed with {code}.", error);
        return status;
    }

    private static Task WriteJournalAsync(
        string path,
        RestoreJournal journal,
        CancellationToken cancellationToken) =>
        WriteAtomicJsonAsync(path, journal, cancellationToken);

    private static Task WriteStatusAsync(
        string staging,
        RestoreStatus status,
        CancellationToken cancellationToken) =>
        WriteAtomicJsonAsync(Path.Combine(staging, StatusFileName), status, cancellationToken);

    private static async Task WriteAtomicJsonAsync<T>(string path, T value, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var pending = path + ".part";
        await File.WriteAllTextAsync(
            pending, JsonSerializer.Serialize(value, ProfileBackupArchive.SerializerOptions), cancellationToken)
            .ConfigureAwait(false);
        await using (var stream = new FileStream(pending, FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
            stream.Flush(flushToDisk: true);
        File.Move(pending, path, overwrite: true);
    }

    private enum RestorePhase
    {
        Prepared,
        Installing,
        Committed,
        RolledBack,
        SyncSettled,
    }

    private sealed record RestoreJournal(
        string OperationId,
        string ArchiveFileName,
        string RecoveryDirectoryName,
        IReadOnlyList<string> ExistingTargets,
        RestorePhase Phase,
        DateTimeOffset? BackupCreatedAtUtc = null,
        string? BackupAppVersion = null);

    public sealed record RestoreStatus(
        bool Success,
        string Code,
        string? RecoveryDirectoryName,
        string? Error,
        DateTimeOffset? BackupCreatedAtUtc = null,
        string? BackupAppVersion = null);

    private sealed class DiscardLogger : ILoggerService
    {
        public static readonly DiscardLogger Instance = new();

        public void Log(LogLevel level, string category, string message, Exception? exception = null)
        {
        }
    }
}
