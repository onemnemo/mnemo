using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Transfer;

namespace Mnemo.Host.Lifecycle;

// Exports write to a sibling file first so a failed write never replaces the last good export.
internal static class ExportDestination
{
    // With no grant the bytes go out in the response.
    public static IResult? Claim(string? grant, ExportGrants grants, out ExportTarget? target)
    {
        target = null;
        if (string.IsNullOrWhiteSpace(grant))
            return null;

        if (grants.TryConsume(grant, out target))
            return null;

        return Results.BadRequest(
            new ErrorDto("unknown_grant", "That destination was not chosen, or the choice has lapsed."));
    }

    public static string PathFor(ExportTarget? target, string extension = "")
    {
        if (target is not null)
        {
            Directory.CreateDirectory(target.Directory);
            var path = Path.Combine(target.Directory, $".mnemo-{Guid.NewGuid():N}.part");
            using var reservation = File.Open(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            return path;
        }

        // Swept here too so a user who only exports still reclaims files a failed export left.
        TransferStagingStore.SweepStale();
        return TransferStagingStore.CreateExportPath(extension);
    }

    // Runs only after a successful write so a bad folder is never remembered.
    public static async Task<IResult> CommitAsync(ExportTarget target, string pending, ISettingsService settings)
    {
        File.Move(pending, target.FullPath, overwrite: true);
        await ExportFolders.RememberAsync(settings, target.Directory).ConfigureAwait(false);
        return Results.Ok(new ExportSavedDto(target.FullPath));
    }

    // Reported only when the person who chose the folder can fix the failure.
    public static IResult Failed(ExportTarget target, string pending, ILoggerService logger, string category, Exception ex)
    {
        Discard(pending);
        logger.Warning(category, $"Could not write an export to {target.FullPath}: {ex.Message}");
        return Results.Json(
            new ErrorDto("write_failed", "The file could not be written to that folder."),
            statusCode: StatusCodes.Status409Conflict);
    }

    // A failure here is ignored so the original error still shows.
    public static void Discard(string path)
    {
        if (!string.IsNullOrEmpty(path))
            TransferStagingStore.TryDeleteFile(path);
    }
}
