using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using Mnemo.Host.Events;
using Mnemo.Host.Notes;
using Xunit;

namespace Mnemo.Host.Tests.Events;

/// <summary>Holds the change event names and the origin header to the client strings read from its source.</summary>
public sealed class ChangeEventWireTests
{
    private const string ClientTypesFile = "mnemo-web/src/events/types.ts";
    private const string ClientOriginFile = "mnemo-web/src/events/origin.ts";

    [Fact]
    public void The_client_listens_for_the_names_the_host_publishes()
    {
        var source = File.ReadAllText(PathOf(ClientTypesFile));

        Assert.Equal(NoteChangeBridge.EventName, Constant(source, "NoteChanged"));
        Assert.Equal(LibraryChangeNotifier.EventName, Constant(source, "LibraryChanged"));
    }

    [Fact]
    public void The_client_sends_the_header_the_host_reads()
    {
        var source = File.ReadAllText(PathOf(ClientOriginFile));
        var match = Regex.Match(source, "ORIGIN_HEADER\\s*=\\s*\"(?<name>[^\"]+)\"");

        Assert.True(match.Success, $"{ClientOriginFile} no longer declares ORIGIN_HEADER.");
        Assert.Equal(ChangeOriginMiddleware.HeaderName, match.Groups["name"].Value);
    }

    private static string Constant(string source, string key)
    {
        var match = Regex.Match(source, key + ":\\s*\"(?<name>[^\"]+)\"");
        Assert.True(match.Success, $"{ClientTypesFile} no longer declares EventType.{key}.");
        return match.Groups["name"].Value;
    }

    private static string PathOf(string relative, [CallerFilePath] string testFile = "")
    {
        var directory = Path.GetDirectoryName(testFile);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory, relative);
            if (File.Exists(candidate))
                return candidate;
            directory = Path.GetDirectoryName(directory);
        }

        throw new FileNotFoundException($"Could not find {relative} above {testFile}.");
    }
}
