using System.Net.Http.Headers;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Services;

namespace Mnemo.Host.Startup;

/// <summary>
/// Reads what the page asks for first while the window is still being created. The first request of each
/// kind is slow, and this way the page does not wait for it.
/// </summary>
internal static class StartupWarmUp
{
    // Only requests the page sends itself at startup. The first /api/settings stores the default theme on a new profile.
    internal static IReadOnlyList<string> Paths(string language) =>
        ["/", "/api/settings", "/api/nav", "/api/settings/values", $"/api/i18n/{language}"];

    /// <summary>Loads the SQLite engine on an in-memory database so the first settings read does not pay for it.</summary>
    public static void LoadSqliteInBackground(ILoggerService logger) =>
        _ = Task.Run(() =>
        {
            try
            {
                using var connection = new SqliteConnection("Data Source=:memory:;Pooling=False");
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "select 1";
                command.ExecuteScalar();
            }
            catch (Exception ex)
            {
                // The stores open the profile themselves and report a real failure there.
                logger.Warning(CrashLog.Category, $"Loading SQLite early failed: {ex.Message}");
            }
        });

    public static void RunInBackground(string apiBaseUrl, string bearerToken, string language, ILoggerService logger) =>
        _ = Task.Run(() => RunAsync(new SocketsHttpHandler { UseProxy = false }, apiBaseUrl, bearerToken, language, logger));

    internal static async Task RunAsync(
        HttpMessageHandler handler, string apiBaseUrl, string bearerToken, string language, ILoggerService logger)
    {
        try
        {
            using var client = new HttpClient(handler) { BaseAddress = new Uri(apiBaseUrl), Timeout = TimeSpan.FromSeconds(10) };
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);
            foreach (var path in Paths(language))
                using (await client.GetAsync(path).ConfigureAwait(false)) { }
        }
        catch (Exception ex)
        {
            // The page sends the same requests itself, so a failure here only costs time.
            logger.Warning(CrashLog.Category, $"Startup warm-up stopped early: {ex.Message}");
        }
    }
}
