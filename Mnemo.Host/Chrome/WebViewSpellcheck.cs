using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Services;

namespace Mnemo.Host.Chrome;

// WebView2 has no API for the dictionary so the Preferences file is written before the WebView exists. The change applies on the next launch.
public static class WebViewSpellcheck
{
    private const string LogCategory = "Mnemo.Host";

    /// <summary>Chromium's own dictionary names, not BCP-47 tags. A name it does not know enables no dictionary.</summary>
    private static readonly Dictionary<string, string> Dictionaries = new(StringComparer.OrdinalIgnoreCase)
    {
        ["en"] = "en-US",
        ["de"] = "de",
        ["es"] = "es",
        ["fr"] = "fr",
        ["nb"] = "nb",
    };

    /// <summary>A language the editor does not offer or an unreadable profile leaves the profile untouched.</summary>
    public static void Apply(string userDataFolder, string language, ILoggerService logger)
    {
        if (!Dictionaries.TryGetValue(language.Trim(), out var dictionary))
        {
            logger.Warning(LogCategory, $"No spellcheck dictionary for language '{language}'; leaving the WebView profile as it is.");
            return;
        }

        // The layout WebView2 creates under its user data folder. It does not exist before the first run.
        var profile = Path.Combine(userDataFolder, "EBWebView", "Default");
        var file = Path.Combine(profile, "Preferences");

        try
        {
            Directory.CreateDirectory(profile);
            var root = ReadProfile(file, logger);

            if (root["spellcheck"] is not JsonObject spellcheck)
            {
                spellcheck = new JsonObject();
                root["spellcheck"] = spellcheck;
            }

            var alreadySet = spellcheck["dictionaries"] is JsonArray current && current.Count == 1 &&
                current[0]?.GetValue<string>() == dictionary;

            // One dictionary only because Chromium checks every enabled dictionary at once. An inherited one would accept words this setting should flag.
            spellcheck["dictionaries"] = new JsonArray(dictionary);

            // Append rather than replace because the list also sets the Accept-Language header and UI language order.
            var listed = OfferLanguage(root, dictionary);

            if (alreadySet && !listed) return;

            File.WriteAllText(file, root.ToJsonString(new JsonSerializerOptions { WriteIndented = false }));
            logger.Info(LogCategory, $"WebView spellcheck dictionary set to '{dictionary}'.");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            // The window opens regardless. A failure only leaves spellcheck in the wrong language.
            logger.Error(LogCategory, $"Could not set the WebView spellcheck dictionary in '{file}'.", ex);
        }
    }

    /// <summary>A missing file means the first run. An unparsable file is logged and replaced by a fresh one.</summary>
    private static JsonObject ReadProfile(string file, ILoggerService logger)
    {
        if (!File.Exists(file)) return new JsonObject();
        try
        {
            if (JsonNode.Parse(File.ReadAllText(file)) is JsonObject parsed) return parsed;
            logger.Warning(LogCategory, $"WebView profile '{file}' is not a JSON object; seeding a fresh one.");
        }
        catch (JsonException ex)
        {
            logger.Error(LogCategory, $"WebView profile '{file}' did not parse; seeding a fresh one.", ex);
        }

        return new JsonObject();
    }

    /// <summary>A regional variant already in the list counts as present.</summary>
    private static bool OfferLanguage(JsonObject root, string dictionary)
    {
        if (root["intl"] is not JsonObject intl)
        {
            intl = new JsonObject();
            root["intl"] = intl;
        }

        var selected = intl["selected_languages"]?.GetValue<string>() ?? string.Empty;
        var language = dictionary.Split('-')[0];
        foreach (var entry in selected.Split(',', StringSplitOptions.RemoveEmptyEntries))
        {
            if (entry.Split('-')[0].Equals(language, StringComparison.OrdinalIgnoreCase)) return false;
        }

        intl["selected_languages"] = selected.Length == 0 ? dictionary : $"{selected},{dictionary}";
        return true;
    }
}
