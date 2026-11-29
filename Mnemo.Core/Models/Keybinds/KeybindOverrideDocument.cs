using System.Text.Json.Serialization;

namespace Mnemo.Core.Models.Keybinds;

public sealed class KeybindOverrideDocument
{
    [JsonPropertyName("enabled")]
    public bool Enabled { get; set; } = true;

    [JsonPropertyName("bindings")]
    public List<KeybindOverrideBindingDto>? Bindings { get; set; }
}

public sealed class KeybindOverrideBindingDto
{
    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "chord";

    /// <summary>Canonical chord string such as Primary+K.</summary>
    [JsonPropertyName("gesture")]
    public string? Gesture { get; set; }

    [JsonPropertyName("steps")]
    public List<string>? Steps { get; set; }
}
