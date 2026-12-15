using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Tests;

/// <summary>
/// The stored note in <c>database-block.json</c> from the web source tree. The web tests read it too.
/// </summary>
public class BlockJsonDatabaseFixtureTests
{
    private static string Fixture()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "MnemoApp.sln")))
            directory = directory.Parent;
        if (directory is null)
            throw new InvalidOperationException("MnemoApp.sln was not found above the test output.");

        var path = Path.Combine(directory.FullName, "mnemo-web", "src", "notes", "model", "fixtures", "database-block.json");
        return File.ReadAllText(path);
    }

    [Fact]
    public void The_stored_note_reads_with_its_database_block()
    {
        var blocks = JsonSerializer.Deserialize<List<Block>>(Fixture())!;

        Assert.Equal([BlockType.Text, BlockType.Database, BlockType.Text], blocks.Select(b => b.Type));
        Assert.Equal(
            new DatabasePayload("7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11"),
            blocks[1].Payload);
    }

    [Fact]
    public void The_stored_note_round_trips_byte_for_byte()
    {
        var stored = Fixture();

        var written = JsonSerializer.Serialize(JsonSerializer.Deserialize<List<Block>>(stored)!);

        Assert.Equal(stored, written);
    }
}
