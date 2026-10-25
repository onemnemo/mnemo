using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;

/// <summary>
/// The installed-app OAuth client of the Google Cloud project. The values are read from a local
/// file, never stored in the repository, and never written to a log.
/// </summary>
public sealed class GoogleOAuthClient
{
    public GoogleOAuthClient(string clientId, string clientSecret, string authUri, string tokenUri)
    {
        ClientId = clientId;
        ClientSecret = clientSecret;
        AuthUri = authUri;
        TokenUri = tokenUri;
    }

    public string ClientId { get; }

    public string ClientSecret { get; }

    public string AuthUri { get; }

    public string TokenUri { get; }

    /// <summary>Reads the JSON file Google Cloud offers for a Desktop client.</summary>
    public static GoogleOAuthClient FromFile(string path) => FromJson(File.ReadAllText(path));

    /// <summary>Reads the same JSON from text, for a client a release build carries inside itself.</summary>
    public static GoogleOAuthClient FromJson(string json)
    {
        using var document = JsonDocument.Parse(json);
        if (!document.RootElement.TryGetProperty("installed", out var installed))
            throw new InvalidDataException("The OAuth client file has no installed client.");
        return new GoogleOAuthClient(
            Required(installed, "client_id"),
            Required(installed, "client_secret"),
            installed.TryGetProperty("auth_uri", out var auth) ? auth.GetString()! : "https://accounts.google.com/o/oauth2/v2/auth",
            installed.TryGetProperty("token_uri", out var token) ? token.GetString()! : "https://oauth2.googleapis.com/token");
    }

    // Keeps the secret out of any log line or exception text that prints the object.
    public override string ToString() => nameof(GoogleOAuthClient);

    private static string Required(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.GetString() is { Length: > 0 } text
            ? text
            : throw new InvalidDataException($"The OAuth client file has no {name}.");
}
