using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>The cheap read sync makes before it runs to see whether the profile has a database.</summary>
public sealed class DatabaseExistsTests
{
    [Fact]
    public async Task A_file_with_no_database_table_has_no_database_and_the_read_does_not_create_one()
    {
        await using var kit = new NoteStoreKit();

        Assert.False(await kit.Databases.AnyExistAsync());

        Assert.Equal(0, await kit.ScalarAsync("SELECT COUNT(*) FROM sqlite_master WHERE name = 'Databases'"));
    }

    [Fact]
    public async Task An_initialized_store_with_no_rows_has_no_database()
    {
        await using var kit = new NoteStoreKit();
        await kit.Databases.InitializeAsync();

        Assert.False(await kit.Databases.AnyExistAsync());
    }

    [Fact]
    public async Task A_created_database_counts_until_it_is_destroyed_with_its_host()
    {
        await using var kit = new NoteStoreKit();
        var host = NewNote("host", "Host");
        host.Blocks = [new() { Type = Mnemo.Core.Models.BlockType.Database, Payload = new Mnemo.Core.Models.DatabasePayload("db-1"), Spans = [Mnemo.Core.Models.InlineSpan.Plain(string.Empty)] }];
        var created = await kit.Databases.CreateAsync(NewDatabase("ignored", "db-1"), host, NewRows(2));
        Assert.True(created.IsSuccess, created.ErrorMessage);

        Assert.True(await kit.Databases.AnyExistAsync());

        await kit.Notes.CaptureNoteAsync("host", "e1");
        await kit.Notes.PurgeNoteAsync("e1");

        Assert.False(await kit.Databases.AnyExistAsync());
    }
}
