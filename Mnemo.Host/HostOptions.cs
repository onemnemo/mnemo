namespace Mnemo.Host;

/// <summary>
/// --dev [url] points the window at the Vite dev server and also binds the API to a fixed port for its proxy.
/// MNEMO_DEVTOOLS=1 opens the web inspector on a packaged build.
/// </summary>
public sealed record HostOptions(bool DevMode, string DevServerUrl, int DevApiPort, string? SpaRootOverride, bool DevTools)
{
    public const int DefaultDevApiPort = 47210;

    public static HostOptions Parse(string[] args)
    {
        var devMode = false;
        var devServerUrl = "http://localhost:5173/";
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--dev")
            {
                devMode = true;
                if (i + 1 < args.Length && !args[i + 1].StartsWith('-'))
                    devServerUrl = args[++i];
            }
        }

        var devApiPort = DefaultDevApiPort;
        var portVariable = Environment.GetEnvironmentVariable("MNEMO_DEV_API_PORT");
        if (!string.IsNullOrWhiteSpace(portVariable) && int.TryParse(portVariable, out var parsedPort))
            devApiPort = parsedPort;

        var devTools = devMode || Environment.GetEnvironmentVariable("MNEMO_DEVTOOLS") == "1";

        return new HostOptions(devMode, devServerUrl, devApiPort, Environment.GetEnvironmentVariable("MNEMO_SPA_ROOT"), devTools);
    }
}
