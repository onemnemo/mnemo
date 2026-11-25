using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

/// <summary>
/// Every list of languages that crosses a boundary comes through here, and everything above it
/// compares ids exactly, so this is where a caller's spelling is replaced by the registry's.
/// </summary>
public sealed class ProofingLanguagesTests
{
    private static readonly ProofingEngineRegistry Registry =
        new([new StubProofingEngine(["en-US", "es-ES", "nb-NO"])]);

    [Fact]
    public void TheRegistrySpellingWinsOverTheCallers()
    {
        Assert.Equal(["en-US", "es-ES"], ProofingLanguages.Canonical(Registry, ["EN-us", "es-es"]));
    }

    [Fact]
    public void DuplicatesAreDroppedAndFirstPlaceIsKept()
    {
        Assert.Equal(["es-ES", "en-US"], ProofingLanguages.Canonical(Registry, ["es-ES", "en-US", "ES-es"]));
    }

    [Fact]
    public void ALanguageNoEngineServesIsDropped()
    {
        Assert.Equal(["en-US"], ProofingLanguages.Canonical(Registry, ["qq-QQ", "en-US", "", null]));
        Assert.Empty(ProofingLanguages.Canonical(Registry, null));
    }

    [Fact]
    public void ALanguageOnlyASecondEngineServesIsKept()
    {
        var registry = new ProofingEngineRegistry(
            [new StubProofingEngine(["en-US"]), new StubProofingEngine(["de-DE"])]);

        Assert.Equal(["de-DE", "en-US"], ProofingLanguages.Canonical(registry, ["DE-de", "en-US"]));
    }
}
