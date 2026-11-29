using System.Collections.Generic;
using System.Globalization;

namespace Mnemo.Core.Models.Widgets;

/// <summary>Missing or malformed values fall back to the schema default.</summary>
public static class WidgetSettingValues
{
    public static string GetString(IReadOnlyDictionary<string, string>? settings, WidgetSettingSchema schema)
    {
        if (settings != null && settings.TryGetValue(schema.Key, out var value) && !string.IsNullOrWhiteSpace(value))
            return value;
        return schema.DefaultValue;
    }

    public static int GetInt(IReadOnlyDictionary<string, string>? settings, WidgetSettingSchema schema)
    {
        var raw = GetString(settings, schema);
        if (int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value))
            return value;
        return int.TryParse(schema.DefaultValue, NumberStyles.Integer, CultureInfo.InvariantCulture, out var fallback) ? fallback : 0;
    }

    public static bool GetBool(IReadOnlyDictionary<string, string>? settings, WidgetSettingSchema schema)
    {
        var raw = GetString(settings, schema);
        if (bool.TryParse(raw, out var value))
            return value;
        return bool.TryParse(schema.DefaultValue, out var fallback) && fallback;
    }

    public static string FromInt(int value) => value.ToString(CultureInfo.InvariantCulture);

    public static string FromBool(bool value) => value ? "true" : "false";
}
