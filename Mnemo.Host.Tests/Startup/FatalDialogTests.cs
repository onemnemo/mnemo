using Mnemo.Host.Startup;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Host.Tests.Startup;

public sealed class FatalDialogTests
{
    private static readonly InvalidOperationException SampleError = new("The socket was already closed.");

    [Fact]
    public void OpensWithTheTitleAsASentence()
    {
        var text = FatalDialog.ComposeMessage(SampleError, "Mnemo could not start", logsDirectory: null);

        Assert.StartsWith($"Mnemo could not start.{Environment.NewLine}{Environment.NewLine}", text);
    }

    [Fact]
    public void NamesTheExceptionTypeAndItsMessage()
    {
        var text = FatalDialog.ComposeMessage(SampleError, "Mnemo could not start", logsDirectory: null);

        Assert.Contains("InvalidOperationException: The socket was already closed.", text);
    }

    [Fact]
    public void PointsAtTheLogDirectory_WhenOneWasResolved()
    {
        var text = FatalDialog.ComposeMessage(SampleError, "Mnemo has stopped", @"C:\Users\alex\AppData\Local\Mnemo\logs");

        Assert.Contains("The full details were written to:", text);
        Assert.Contains(@"C:\Users\alex\AppData\Local\Mnemo\logs", text);
    }

    [Fact]
    public void SaysNothingAboutLogs_WhenTheDirectoryCouldNotBeResolved()
    {
        var text = FatalDialog.ComposeMessage(SampleError, "Mnemo has stopped", logsDirectory: null);

        Assert.DoesNotContain("written to", text);
    }

    [Fact]
    public void TheStartupAndCrashTitlesReadAsDifferentSentences()
    {
        var startup = FatalDialog.ComposeMessage(SampleError, "Mnemo could not start", logsDirectory: null);
        var crash = FatalDialog.ComposeMessage(SampleError, "Mnemo has stopped", logsDirectory: null);

        Assert.NotEqual(startup, crash);
    }

    [Fact]
    public void ANewerDatabase_IsRecognisedEvenWhenWrapped()
    {
        var newer = new NewerSchemaException(999, 14);

        Assert.True(FatalDialog.IsNewerData(newer));
        Assert.True(FatalDialog.IsNewerData(new InvalidOperationException("Startup failed.", newer)));
        Assert.False(FatalDialog.IsNewerData(SampleError));
    }
}
