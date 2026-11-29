using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Host.Tests.Trash;

internal static class TrashStartup
{
    public static async Task StartAsync(TrashMaintenance maintenance, TrashDatabase database)
    {
        await database.InitializeAsync().ConfigureAwait(false);
        await database.CountAsync("SELECT COUNT(*) FROM sqlite_master;", null, CancellationToken.None).ConfigureAwait(false);

        maintenance.StartInBackground();

        var deadline = DateTime.UtcNow.AddSeconds(30);
        while (!maintenance.IsReady)
        {
            if (DateTime.UtcNow > deadline)
                throw new TimeoutException("The trash never finished starting.");
            await Task.Delay(10).ConfigureAwait(false);
        }
    }
}
