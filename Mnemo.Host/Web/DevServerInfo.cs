using System.Text.Json;

namespace Mnemo.Host.Web;

/// <summary>Dev mode has no templated index token. The Vite proxy reads the port and token from this file.</summary>
public static class DevServerInfo
{
    public static string? Write(int apiPort, string bearerToken)
    {
        var path = ResolvePath();
        if (path is null)
            return null;

        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(new { port = apiPort, token = bearerToken }));
        return path;
    }

    private static string? ResolvePath()
    {
        var overridePath = Environment.GetEnvironmentVariable("MNEMO_DEV_INFO_FILE");
        if (!string.IsNullOrWhiteSpace(overridePath))
            return Path.GetFullPath(overridePath);

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "MnemoApp.sln")))
                return Path.Combine(dir.FullName, "mnemo-web", ".dev", "api.json");

            dir = dir.Parent;
        }

        return null;
    }
}
