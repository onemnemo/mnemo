using Mnemo.Host.Transfer;

namespace Mnemo.Host.Tests.Transfer;

/// <summary>What a failed file in an import batch sends to the client and what it keeps for the log.</summary>
public sealed class ImportErrorsTests
{
    [Fact]
    public void Add_SendsAKeyAndTheFileNameAndKeepsTheDetailForTheLog()
    {
        var errors = new ImportErrors();

        errors.Add("ImportFileFailed", "deck.apkg", "InvalidDataException: bad zip");

        var wire = Assert.Single(errors.Wire);
        Assert.Equal("ImportFileFailed", wire.Key);
        Assert.Equal("deck.apkg", wire.Params["fileName"]);
        Assert.DoesNotContain("bad zip", string.Concat(wire.Params.Values));
        Assert.Equal("\"deck.apkg\": InvalidDataException: bad zip", Assert.Single(errors.Log));
    }

    [Fact]
    public void Add_WithoutAFileName_SendsNoParams()
    {
        var errors = new ImportErrors();

        errors.Add("ImportFileUnavailable", null, "A selected file is no longer available.");

        Assert.Empty(Assert.Single(errors.Wire).Params);
    }
}
