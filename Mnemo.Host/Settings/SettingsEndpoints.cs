using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Flashcards;

namespace Mnemo.Host.Settings;

// Backed by the same stored keys as the rest of the app so every reader sees a set preference.
public static class SettingsEndpoints
{
    private const string LanguageSettingKey = AppLanguage.SettingKey;

    private const string ProofingLanguageKey = "Proofing.Language";
    private const string ProofingLanguagesKey = "Proofing.Languages";

    public static void MapSettings(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/settings", async (IThemeService themes, ISettingsService settings, ILocalizationService localization) =>
        {
            var theme = await themes.GetCurrentThemeAsync().ConfigureAwait(false);
            var language = await AppLanguage.ResolveAsync(settings, localization).ConfigureAwait(false);
            // The SPA renders with the lowercase id while the store holds the canonical name.
            return new AppSettingsDto(theme.ToLowerInvariant(), language);
        });

        endpoints.MapGet("/api/themes", async (IThemeService themes) =>
        {
            var all = await themes.GetAllThemesAsync().ConfigureAwait(false);
            return all.Select(ThemeDto.FromManifest).ToList();
        });

        endpoints.MapPut("/api/settings/theme", async (UpdateSettingDto body, IThemeService themes) =>
        {
            // ApplyThemeAsync matches case-insensitively and migrates retired names.
            await themes.ApplyThemeAsync(body.Value).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapPut("/api/settings/language", async (UpdateSettingDto body, ISettingsService settings, ILocalizationService localization, CancellationToken cancellationToken) =>
        {
            await settings.SetAsync(LanguageSettingKey, body.Value).ConfigureAwait(false);
            // Persisting and switching the culture are one action so server strings follow.
            await localization.SetLanguageAsync(body.Value, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapGet("/api/settings/values", async (IStorageProvider storage) =>
        {
            var values = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            var secrets = new Dictionary<string, bool>(StringComparer.Ordinal);

            foreach (var descriptor in SettingsKeyRegistry.All)
            {
                var stored = await ReadRawAsync(storage, descriptor.Key).ConfigureAwait(false);
                if (descriptor.WriteOnly)
                    secrets[descriptor.Key] = stored is { ValueKind: JsonValueKind.String } secret
                                              && !string.IsNullOrEmpty(secret.GetString());
                else if (stored is { } value)
                    values[descriptor.Key] = value;
            }

            return new SettingsValuesDto(values, secrets);
        });

        endpoints.MapPut("/api/settings/values/{key}", async (string key, SettingValueDto body, ISettingsService settings, IServiceProvider services) =>
        {
            if (!SettingsKeyRegistry.TryGet(key, out var descriptor))
                return Results.NotFound(new ErrorDto("unknown_setting", $"'{key}' is not an exposed setting."));

            if (RejectUnknownProofingLanguage(key, body.Value, services) is { } rejected)
                return rejected;

            if (RejectBadTagColours(key, body.Value) is { } badColours)
                return badColours;

            if (RejectBadDayStart(key, body.Value) is { } badHour)
                return badHour;

            switch (descriptor.Kind)
            {
                case SettingValueKind.Boolean when body.Value.ValueKind is JsonValueKind.True or JsonValueKind.False:
                    await settings.SetAsync(key, body.Value.GetBoolean()).ConfigureAwait(false);
                    return Results.NoContent();

                case SettingValueKind.Text when body.Value.ValueKind is JsonValueKind.String:
                    await settings.SetAsync(key, body.Value.GetString() ?? string.Empty).ConfigureAwait(false);
                    return Results.NoContent();

                case SettingValueKind.StringList when body.Value.ValueKind is JsonValueKind.Array:
                {
                    var items = ReadStringList(body.Value);
                    if (items is null)
                        return InvalidValue($"'{key}' is stored as a {Shape(descriptor.Kind)}.");

                    // Proofing languages are written by the proofing service so they share one lock with the dictionary import.
                    if (string.Equals(key, ProofingLanguagesKey, StringComparison.Ordinal))
                        return await WriteProofingLanguagesAsync(key, items, services).ConfigureAwait(false);

                    await settings.SetAsync(key, items).ConfigureAwait(false);
                    return Results.NoContent();
                }

                default:
                    return InvalidValue($"'{key}' is stored as a {Shape(descriptor.Kind)}.");
            }
        });
    }

    private static string[]? ReadStringList(JsonElement value)
    {
        var items = new List<string>();
        foreach (var element in value.EnumerateArray())
        {
            if (element.ValueKind is not JsonValueKind.String)
                return null;

            items.Add(element.GetString() ?? string.Empty);
        }

        return [.. items];
    }

    // A tag is refused rather than dropped since a choice every check ignores is worse than a failed write.
    internal static async Task<IResult> WriteProofingLanguagesAsync(string key, IReadOnlyList<string> requested, IServiceProvider services)
    {
        var proofing = services.GetRequiredService<IProofingService>();
        var stored = await proofing.SetLanguagesAsync(requested, CancellationToken.None).ConfigureAwait(false);
        return stored is null
            ? InvalidValue($"'{key}' takes languages this machine can check.")
            : Results.NoContent();
    }

    private const string TagColoursKey = "Notes.TagColours";
    private const int MaxTagColoursLength = 64 * 1024;

    internal static IResult? RejectBadDayStart(string key, JsonElement value)
    {
        if (!string.Equals(key, IStudyDayService.DayStartSettingKey, StringComparison.Ordinal)
            || value.ValueKind is not JsonValueKind.String)
        {
            return null;
        }

        return StudyDayService.TryParseHour(value.GetString(), out _)
            ? null
            : InvalidValue($"'{key}' is an hour from 0 to 23.");
    }

    // An empty value clears the map so it is allowed.
    internal static IResult? RejectBadTagColours(string key, JsonElement value)
    {
        if (!string.Equals(key, TagColoursKey, StringComparison.Ordinal) || value.ValueKind is not JsonValueKind.String)
            return null;

        var raw = value.GetString() ?? string.Empty;
        if (raw.Length == 0)
            return null;
        if (raw.Length > MaxTagColoursLength)
            return InvalidValue($"'{key}' is too large.");

        try
        {
            using var doc = JsonDocument.Parse(raw);
            if (doc.RootElement.ValueKind is not JsonValueKind.Object
                || doc.RootElement.EnumerateObject().Any(p => p.Value.ValueKind is not JsonValueKind.Number))
                return InvalidValue($"'{key}' is a JSON object of tag name to colour number.");
        }
        catch (JsonException)
        {
            return InvalidValue($"'{key}' is a JSON object of tag name to colour number.");
        }

        return null;
    }

    private static IResult InvalidValue(string message) =>
        Results.BadRequest(new ErrorDto("invalid_setting_value", message));

    private static string Shape(SettingValueKind kind) => kind switch
    {
        SettingValueKind.Boolean => "boolean",
        SettingValueKind.StringList => "list of strings",
        _ => "string",
    };

    // The valid values depend on the dictionaries shipped so the proofing service is asked.
    internal static IResult? RejectUnknownProofingLanguage(string key, JsonElement value, IServiceProvider services)
    {
        if (!string.Equals(key, ProofingLanguageKey, StringComparison.Ordinal))
            return null;

        if (value.ValueKind is not JsonValueKind.String)
            return null;

        // Resolved here so a broken proofing service fails only the key that needs it.
        var proofing = services.GetRequiredService<IProofingService>();
        var language = value.GetString() ?? string.Empty;
        return proofing.IsInstalled(language)
            ? null
            : Results.BadRequest(new ErrorDto("proofing_language_unknown", $"'{language}' has no installed dictionary."));
    }

    // Reads through IStorageProvider since caching a JsonElement would break later bool reads.
    private static async Task<JsonElement?> ReadRawAsync(IStorageProvider storage, string key)
    {
        var result = await storage.LoadAsync<JsonElement>(key).ConfigureAwait(false);
        if (!result.IsSuccess)
            return null;

        // A missing key yields a default JsonElement that reads as undefined.
        var value = result.Value;
        return value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null ? null : value;
    }
}
