namespace Mnemo.Host.Web;

/// <summary>Serve the policy with the page because it names a nonce that appears only in this HTML.</summary>
public sealed record SpaDocument(string Html, string ContentSecurityPolicy);
