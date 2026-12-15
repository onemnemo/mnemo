using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Sync.Setup;

namespace Mnemo.Host.Databases;

/// <summary>Whether sync is turned on for this profile. A seam so tests can flip it.</summary>
public interface ISyncEnabled
{
    bool IsEnabled { get; }
}

/// <summary>
/// Reads the enabled flag from the stored sync configuration, a small file read per call. The running
/// coordinator is not asked: it loads the file only when sync starts, so while sync is unavailable in
/// this run it would report off for a profile whose stored configuration has sync on.
/// </summary>
public sealed class StoredSyncEnabled(SyncConfigStore store) : ISyncEnabled
{
    public bool IsEnabled => store.Load().Enabled;
}

/// <summary>Lets a package bring databases in while sync is off.</summary>
public sealed class DatabaseImportPolicy(ISyncEnabled sync) : IDatabaseImportPolicy
{
    public Task<bool> IsOpenAsync(CancellationToken cancellationToken = default) => Task.FromResult(!sync.IsEnabled);
}

public static class DatabaseCreationGate
{
    public const string DeveloperModeKey = "App.DeveloperMode";

    /// <summary>
    /// Closes a route that makes a new database unless developer mode is on and sync is off. Developer
    /// mode off answers <c>databases_creation_off</c> and wins over sync on, which answers
    /// <c>databases_sync_on</c>. Databases that already exist are read and edited whatever this says. Sync
    /// does not turn on or run while a database exists, so the two stay apart.
    /// </summary>
    public static RouteHandlerBuilder RequireDatabaseCreation(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var services = context.HttpContext.RequestServices;
            var developerMode = await services.GetRequiredService<ISettingsService>()
                .GetAsync(DeveloperModeKey, false)
                .ConfigureAwait(false);
            if (!developerMode)
            {
                return Results.Json(
                    new ErrorDto("databases_creation_off", "Creating databases is not available."),
                    statusCode: StatusCodes.Status403Forbidden);
            }

            if (services.GetRequiredService<ISyncEnabled>().IsEnabled)
            {
                return Results.Json(
                    new ErrorDto("databases_sync_on", "Databases cannot be created while sync is on."),
                    statusCode: StatusCodes.Status403Forbidden);
            }

            return await next(context).ConfigureAwait(false);
        });
}
