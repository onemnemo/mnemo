using System.Text.Json;
using Mnemo.Core.Models.Keybinds;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Keybinds;
using Mnemo.Infrastructure.Modules.Core;
using Mnemo.Infrastructure.Modules.Flashcards;
using Mnemo.Infrastructure.Modules.Mindmap;
using Mnemo.Infrastructure.Modules.Notes;
using Mnemo.Infrastructure.Modules.Overview;
using Mnemo.Infrastructure.Modules.Proofing;
using Mnemo.Infrastructure.Modules.Settings;
using Mnemo.Infrastructure.Modules.Statistics;
using Mnemo.Infrastructure.Services.Keybinds;

namespace Mnemo.Infrastructure.Tests.Keybinds;

public sealed class CorePaletteKeybindManifestTests
{
    private sealed class Registry : IKeybindManifestRegistry
    {
        private readonly List<KeybindActionDefinition> _all = [];
        public void Register(KeybindActionDefinition definition) => _all.Add(definition);
        public IReadOnlyList<KeybindActionDefinition> GetAll() => _all;
    }

    private static List<KeybindActionDefinition> Core()
    {
        var registry = new Registry();
        new CoreBackendModule().RegisterKeybindManifest(registry);
        return registry.GetAll().ToList();
    }

    [Fact]
    public void TheCommandPaletteOpensOnCtrlShiftPAndWorksWhileTyping()
    {
        var definition = Core().Single(d => d.ActionId == "global.commands");

        Assert.Equal("Primary+Shift+P", CanonicalKeyGestureCodec.ToCanonicalString(definition.Bindings.Single().Chord!.Value));
        Assert.Equal(KeybindScope.Global, definition.Scope);
        Assert.True(definition.AllowedDuringTextCapture);
    }

    [Fact]
    public void SettingsOpensOnCtrlCommaAndYieldsWhileTyping()
    {
        var definition = Core().Single(d => d.ActionId == "global.settings");

        Assert.Equal("Primary+OemComma", CanonicalKeyGestureCodec.ToCanonicalString(definition.Bindings.Single().Chord!.Value));
        Assert.False(definition.AllowedDuringTextCapture);
    }

    [Fact]
    public void NoModuleChordClashesWithAnotherAction()
    {
        var registry = new Registry();
        IModule[] modules =
        [
            new CoreBackendModule(), new FlashcardsBackendModule(), new MindmapBackendModule(), new NotesBackendModule(),
            new OverviewBackendModule(), new ProofingBackendModule(), new SettingsBackendModule(), new StatisticsBackendModule(),
        ];
        foreach (var module in modules) module.RegisterKeybindManifest(registry);
        var armed = registry.GetAll().ToList();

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
    public void TheCommandPaletteHasALabelAndADescription(string language)
    {
        var assembly = typeof(CoreBackendModule).Assembly;
        using var stream = assembly.GetManifestResourceStream($"Mnemo.Infrastructure.Languages.{language}.json");
        Assert.NotNull(stream);
        var labels = JsonDocument.Parse(stream).RootElement.GetProperty("Keybinds");
        var definition = Core().Single(d => d.ActionId == "global.commands");

        Assert.True(labels.TryGetProperty(definition.DisplayLabelKey!, out _), $"{language} has no label");
        Assert.True(labels.TryGetProperty(definition.DisplayDescriptionKey!, out _), $"{language} has no description");
    }
}
