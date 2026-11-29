using System.Collections.Generic;
using System.Text.Json;

namespace Mnemo.Host.Contracts;

/// <summary>Keys with nothing stored are absent so the SPA applies its own default. Secrets never appear in Values.</summary>
public sealed record SettingsValuesDto(
    IReadOnlyDictionary<string, JsonElement> Values,
    IReadOnlyDictionary<string, bool> Secrets);

/// <summary>The JSON kind must match the registered kind. An empty string clears a secret.</summary>
public sealed record SettingValueDto(JsonElement Value);
