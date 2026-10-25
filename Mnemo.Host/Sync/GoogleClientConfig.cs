using System.Reflection;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

namespace Mnemo.Host.Sync;

/// <summary>
/// Finds the Google OAuth client this build signs in with. The client file is never in the
/// repository: development points <see cref="FileVariable"/> at a local copy, and a release build
/// embeds one from a secret. A build with neither has no sync.
/// </summary>
public static class GoogleClientConfig
{
    public const string FileVariable = "MNEMO_GOOGLE_OAUTH_FILE";

    public const string ResourceName = "Mnemo.Host.Sync.google-oauth.json";

    /// <summary>The client, or null when this build has none. A file that is named but unreadable is an error.</summary>
    public static GoogleOAuthClient? Resolve(string? fileVariable = null, Assembly? assembly = null)
    {
        var path = fileVariable ?? Environment.GetEnvironmentVariable(FileVariable);
        if (!string.IsNullOrWhiteSpace(path))
            return GoogleOAuthClient.FromFile(path);

        using var stream = (assembly ?? typeof(GoogleClientConfig).Assembly).GetManifestResourceStream(ResourceName);
        if (stream is null)
            return null;
        using var reader = new StreamReader(stream);
        return GoogleOAuthClient.FromJson(reader.ReadToEnd());
    }
}
