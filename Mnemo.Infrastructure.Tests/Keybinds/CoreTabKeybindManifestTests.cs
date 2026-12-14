using System.Text.Json;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;
using Mnemo.Infrastructure.Modules.Core;
using Mnemo.Infrastructure.Modules.Flashcards;
using Mnemo.Infrastructure.Services.Keybinds;

namespace Mnemo.Infrastructure.Tests.Keybinds;

public sealed class CoreTabKeybindManifestTests
{
    private sealed class Registry : IKeybindManifestRegistry
    {
        private readonly List<KeybindActionDefinition> _all = [];
        public void Register(KeybindActionDefinition definition) => _all.Add(definition);
        public IReadOnlyList<KeybindActionDefinition> GetAll() => _all;
    }

    private static List<KeybindActionDefinition> Tabs()
    {
        var registry = new Registry();
        new CoreBackendModule().RegisterKeybindManifest(registry);
        return registry.GetAll().Where(d => d.ActionId.StartsWith("tabs.", StringComparison.Ordinal)).ToList();
    }

    private static string ChordOf(KeybindActionDefinition definition) =>
        CanonicalKeyGestureCodec.ToCanonicalString(definition.Bindings.Single().Chord!.Value);

    [Fact]
    public void EveryTabVerbHasItsDefaultChord()
    {
        var chords = Tabs().ToDictionary(d => d.ActionId, ChordOf, StringComparer.Ordinal);

        Assert.Equal("Primary+T", chords["tabs.new"]);
        Assert.Equal("Primary+W", chords["tabs.close"]);
        Assert.Equal("Primary+Shift+T", chords["tabs.reopen"]);
        Assert.Equal("Alt+Left", chords["tabs.back"]);
        Assert.Equal("Alt+Right", chords["tabs.forward"]);
        for (var n = 1; n <= 8; n++) Assert.Equal($"Primary+D{n}", chords[$"tabs.jump-{n}"]);
        Assert.Equal("Primary+D9", chords["tabs.jump-last"]);
        Assert.Equal(16, chords.Count);
    }

    [Fact]
    public void NextAndPreviousAreTheLiteralCtrlChordNeverPrimary()
    {
        var all = Tabs().ToDictionary(d => d.ActionId, StringComparer.Ordinal);

        Assert.Equal("Ctrl+Tab", ChordOf(all["tabs.next"]));
        Assert.Equal("Ctrl+Shift+Tab", ChordOf(all["tabs.previous"]));
    }

    [Fact]
    public void TabVerbsWorkWhileTypingButHistoryDoesNot()
    {
        foreach (var definition in Tabs())
        {
            var history = definition.ActionId is "tabs.back" or "tabs.forward";
            Assert.Equal(!history, definition.AllowedDuringTextCapture);
            Assert.Equal(KeybindScope.Global, definition.Scope);
        }
    }

    [Fact]
    public void TabChordsDoNotClashWithEachOtherOrTheFlashcardChords()
    {
        var registry = new Registry();
        new CoreBackendModule().RegisterKeybindManifest(registry);
        var armed = registry.GetAll().Concat(FlashcardsKeybindManifest.Definitions).ToList();

        var errors = KeybindConflictAnalyzer.Analyze(armed).Where(c => c.Severity == KeybindConflictSeverity.Error);

        Assert.Empty(errors);
    }

    [Theory]
    [InlineData("en")]
    [InlineData("de")]
    [InlineData("es")]
    [InlineData("fr")]
    [InlineData("ja")]
    [InlineData("nb")]
    public void EveryTabActionAndItsCategoryHasALabel(string language)
    {
        var assembly = typeof(CoreBackendModule).Assembly;
        using var stream = assembly.GetManifestResourceStream($"Mnemo.Infrastructure.Languages.{language}.json");
        Assert.NotNull(stream);
        var labels = JsonDocument.Parse(stream).RootElement.GetProperty("Keybinds");
        var missing = new List<string>();

        foreach (var definition in Tabs())
        {
            foreach (var key in new[] { definition.DisplayLabelKey, definition.DisplayDescriptionKey, definition.DisplayCategoryKey })
            {
                if (key is not null && !labels.TryGetProperty(key, out _)) missing.Add(key);
            }
        }

        Assert.True(missing.Count == 0, $"{language} has no label for: {string.Join(", ", missing.Distinct())}");
    }
}
