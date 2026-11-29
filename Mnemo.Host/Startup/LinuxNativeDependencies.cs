using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Host.Startup;

// The loader message names the missing soname this reads.
internal static class LinuxNativeDependencies
{
    private const string Namespace = "App";

    // Ubuntu 24.04 and Debian 13 renamed the GTK package so both commands are listed.
    private static readonly (string Soname, string Package, string? NewerPackage, string Description)[] Known =
    [
        ("libnotify.so.4", "libnotify4", null, "libnotify"),
        ("libwebkit2gtk-4.1.so.0", "libwebkit2gtk-4.1-0", null, "WebKitGTK 4.1"),
        ("libjavascriptcoregtk-4.1.so.0", "libjavascriptcoregtk-4.1-0", null, "JavaScriptCoreGTK 4.1"),
        ("libgtk-3.so.0", "libgtk-3-0", "libgtk-3-0t64", "GTK 3"),
        ("libgdk-3.so.0", "libgtk-3-0", "libgtk-3-0t64", "GTK 3"),
    ];

    private static readonly Lazy<IReadOnlyDictionary<string, string>> English = new(LoadEnglish);

    public static string Title(ILocalizationService? localization = null) => Text(localization, "MissingPackageTitle");

    // Commands and package names are never translated.
    public static string? DescribeMissingPackage(
        Exception error, string? logsDirectory = null, ILocalizationService? localization = null)
    {
        for (var current = error; current is not null; current = current.InnerException)
        {
            if (current is not DllNotFoundException)
                continue;

            foreach (var (soname, package, newerPackage, description) in Known)
            {
                if (!current.Message.Contains(soname, StringComparison.Ordinal))
                    continue;

                var nl = Environment.NewLine;
                var install = $"sudo apt install {package}";
                if (newerPackage is not null)
                    install += $"{nl}{Text(localization, "MissingPackageNewerRelease")}{nl}sudo apt install {newerPackage}";

                var message = Text(localization, "MissingPackageBody").Replace("{0}", description).Replace("{1}", soname)
                    + $"{nl}{nl}{Text(localization, "MissingPackageInstall")}{nl}{install}"
                    + $"{nl}{nl}{Text(localization, "MissingPackageOtherDistributions").Replace("{0}", description)}";
                return logsDirectory is null
                    ? message
                    : message + $"{nl}{nl}{Text(localization, "MissingPackageLogs")}{nl}{logsDirectory}";
            }
        }

        return null;
    }

    private static string Text(ILocalizationService? localization, string key)
    {
        // A service with no language loaded answers with the key itself.
        var loaded = localization?.T(key, Namespace);
        if (loaded is not null && loaded != key)
            return loaded;

        return English.Value.TryGetValue(key, out var english) ? english : key;
    }

    private static IReadOnlyDictionary<string, string> LoadEnglish()
    {
        try
        {
            var bundle = new EmbeddedBuiltInTranslationSource().GetTranslationsForCulture("en");
            return bundle.TryGetValue(Namespace, out var keys) ? keys : new Dictionary<string, string>();
        }
        catch (Exception ex)
        {
            // A read fault must not replace the one being reported.
            CrashLog.Write("The English text for the missing package notice did not load.", ex);
            return new Dictionary<string, string>();
        }
    }
}
