using Mnemo.Host.Lifecycle;

namespace Mnemo.Host.Tests.Lifecycle;

public sealed class ReservedFileNamesTests
{
    [Theory]
    [InlineData("CON")]
    [InlineData("con")]
    [InlineData("PRN")]
    [InlineData("AUX")]
    [InlineData("NUL")]
    [InlineData("COM3")]
    [InlineData("com3")]
    [InlineData("LPT9")]
    [InlineData("nul.backup")]
    [InlineData("CONIN$")]
    [InlineData("conout$")]
    // Windows strips the trailing space and opens the console device.
    [InlineData("CON ")]
    [InlineData(" nul .txt")]
    public void MatchesAReservedName(string name) => Assert.True(ReservedFileNames.IsReserved(name));

    [Theory]
    [InlineData("Console notes")]
    [InlineData("notes")]
    [InlineData("Comfort")]
    [InlineData("")]
    public void LeavesAnOrdinaryNameAlone(string name) => Assert.False(ReservedFileNames.IsReserved(name));
}
