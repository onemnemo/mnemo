using System.Linq;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

public sealed class ProofingEngineRegistryTests
{
    private static StubProofingEngine Engine(string id, int priority, params string[] languages) =>
        new(languages) { EngineId = id, PriorityValue = priority };

    [Fact]
    public void TheEngineWithTheHighestPriorityIsTheOnlyOneReturned()
    {
        var registry = new ProofingEngineRegistry(
            [Engine("bundled", 100, "en-US"), Engine("system", 200, "en-US"), Engine("imported", 300, "en-US")]);

        Assert.Equal("imported", Assert.Single(registry.EnginesFor("en-US")).Id);
    }

    [Fact]
    public void RegistrationOrderDoesNotDecideAWinner()
    {
        var registry = new ProofingEngineRegistry(
            [Engine("imported", 300, "en-US"), Engine("bundled", 100, "en-US")]);

        Assert.Equal("imported", Assert.Single(registry.EnginesFor("en-US")).Id);
    }

    [Fact]
    public void ATieGoesToTheFirstRegistered()
    {
        var registry = new ProofingEngineRegistry([Engine("first", 100, "en-US"), Engine("second", 100, "en-US")]);

        Assert.Equal("first", Assert.Single(registry.EnginesFor("en-US")).Id);
    }

    [Fact]
    public void PriorityIsAskedPerLanguage()
    {
        var registry = new ProofingEngineRegistry(
            [Engine("system", 200, "en-US", "nb-NO"), Engine("bundled", 100, "en-US", "es-ES")]);

        Assert.Equal("system", registry.EnginesFor("nb-NO").Single().Id);
        Assert.Equal("bundled", registry.EnginesFor("es-ES").Single().Id);
        Assert.Equal("system", registry.EnginesFor("EN-us").Single().Id);
    }

    [Fact]
    public void ALanguageNoEngineServesHasNoEngines()
    {
        var registry = new ProofingEngineRegistry([Engine("bundled", 100, "en-US")]);

        Assert.Empty(registry.EnginesFor("de-DE"));
        Assert.Empty(registry.EnginesFor(""));
        Assert.Null(registry.Find("de-DE"));
        Assert.Equal("en-US", registry.Find("EN-us"));
    }

    [Fact]
    public void LanguagesAreTheSortedUnionOfEveryEngine()
    {
        var registry = new ProofingEngineRegistry(
            [Engine("a", 100, "es-ES", "en-US"), Engine("b", 200, "en-us", "nb-NO")]);

        Assert.Equal(["en-US", "es-ES", "nb-NO"], registry.Languages);
    }

    [Fact]
    public void AFailedEngineGivesWayToTheNextHighestPriority()
    {
        var system = Engine("system", 200, "en-US");
        system.Unreadable.Add("en-US");
        var registry = new ProofingEngineRegistry([Engine("bundled", 100, "en-US"), system]);

        Assert.Equal("bundled", Assert.Single(registry.EnginesFor("en-US")).Id);
    }

    [Fact]
    public void TheFailureIsPerLanguage()
    {
        var system = Engine("system", 200, "en-US", "es-ES");
        system.Unreadable.Add("en-US");
        var registry = new ProofingEngineRegistry([Engine("bundled", 100, "en-US", "es-ES"), system]);

        Assert.Equal("system", registry.EnginesFor("es-ES").Single().Id);
    }

    [Fact]
    public void WhenEveryEngineFailedTheBestOneStillAnswers()
    {
        var system = Engine("system", 200, "en-US");
        var bundled = Engine("bundled", 100, "en-US");
        system.Unreadable.Add("en-US");
        bundled.Unreadable.Add("en-US");
        var registry = new ProofingEngineRegistry([bundled, system]);

        Assert.Equal("system", Assert.Single(registry.EnginesFor("en-US")).Id);
    }
}
