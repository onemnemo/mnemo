using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Library;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Tests.Widgets;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Library;

public sealed class LibraryFolderServiceTests : IAsyncLifetime
{
    private readonly string _path = Path.Combine(Path.GetTempPath(), $"mnemo_library_{Guid.NewGuid():N}.db");
    private LibraryStore _store = null!;
    private LibraryFolderService _folders = null!;

    public Task InitializeAsync()
    {
        _store = new LibraryStore(new TestLogger(), _path);
        _folders = new LibraryFolderService(_store);
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        await _store.DisposeAsync();
        SqliteTestPools.ClearPoolFor(_path);
        foreach (var suffix in new[] { string.Empty, "-wal", "-shm" })
        {
            try
            {
                File.Delete(_path + suffix);
            }
            catch (IOException)
            {
            }
        }
    }

    [Fact]
    public async Task Update_renames_moves_and_places_in_one_write()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;
        var x = (await _folders.CreateAsync("X", b.Id)).Value!;
        var y = (await _folders.CreateAsync("Y", b.Id)).Value!;

        var result = await _folders.UpdateAsync(y.Id, new LibraryFolderUpdate("Renamed", a.Id, 0));

        Assert.Equal(LibraryFolderUpdateResult.Updated, result);
        var moved = await _folders.GetAsync(y.Id);
        Assert.Equal("Renamed", moved!.Name);
        Assert.Equal(a.Id, moved.ParentId);
        Assert.Equal(0, moved.SortOrder);
        Assert.Equal(0, (await _folders.GetAsync(x.Id))!.SortOrder);
    }

    [Fact]
    public async Task Update_without_a_name_keeps_the_name()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;

        await _folders.UpdateAsync(b.Id, new LibraryFolderUpdate(null, a.Id, null));

        var moved = await _folders.GetAsync(b.Id);
        Assert.Equal("B", moved!.Name);
        Assert.Equal(a.Id, moved.ParentId);
    }

    [Fact]
    public async Task A_refused_update_changes_nothing()
    {
        var parent = (await _folders.CreateAsync("Parent", null)).Value!;
        var child = (await _folders.CreateAsync("Child", parent.Id)).Value!;

        var loop = await _folders.UpdateAsync(parent.Id, new LibraryFolderUpdate("Renamed", child.Id, 0));
        var unknownParent = await _folders.UpdateAsync(parent.Id, new LibraryFolderUpdate("Renamed", "nope", 0));
        var missing = await _folders.UpdateAsync("nope", new LibraryFolderUpdate("Renamed", null, 0));

        Assert.Equal(LibraryFolderUpdateResult.WouldLoop, loop);
        Assert.Equal(LibraryFolderUpdateResult.UnknownParent, unknownParent);
        Assert.Equal(LibraryFolderUpdateResult.NotFound, missing);
        var kept = await _folders.GetAsync(parent.Id);
        Assert.Equal("Parent", kept!.Name);
        Assert.Null(kept.ParentId);
    }

    [Fact]
    public async Task Created_folders_append_after_their_siblings()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;
        var child = (await _folders.CreateAsync("Child", a.Id)).Value!;

        Assert.Equal(0, a.SortOrder);
        Assert.Equal(1, b.SortOrder);
        Assert.Equal(0, child.SortOrder);
        Assert.Equal(a.Id, child.ParentId);
        Assert.Equal(3, (await _folders.ListAsync()).Count);
    }

    [Fact]
    public async Task A_blank_name_is_refused()
    {
        Assert.False((await _folders.CreateAsync("   ", null)).IsSuccess);

        var folder = (await _folders.CreateAsync("A", null)).Value!;
        Assert.Equal(LibraryFolderUpdateResult.InvalidName, await _folders.UpdateAsync(folder.Id, new LibraryFolderUpdate("", null, null)));
    }

    [Fact]
    public async Task A_folder_cannot_be_created_under_an_unknown_parent()
    {
        Assert.False((await _folders.CreateAsync("A", "missing")).IsSuccess);
    }

    [Fact]
    public async Task A_rename_keeps_the_place_and_changes_the_name()
    {
        var folder = (await _folders.CreateAsync("Old", null)).Value!;

        Assert.Equal(LibraryFolderUpdateResult.Updated, await _folders.UpdateAsync(folder.Id, new LibraryFolderUpdate("  New  ", null, null)));

        var read = await _folders.GetAsync(folder.Id);
        Assert.Equal("New", read!.Name);
        Assert.Equal(folder.SortOrder, read.SortOrder);
        Assert.Equal(folder.CreatedAt, read.CreatedAt);
    }

    [Fact]
    public async Task A_move_without_an_order_puts_the_folder_last_under_the_new_parent()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;
        await _folders.CreateAsync("Existing", b.Id);

        Assert.Equal(LibraryFolderUpdateResult.Updated, await _folders.UpdateAsync(a.Id, new LibraryFolderUpdate(null, b.Id, null)));

        var moved = await _folders.GetAsync(a.Id);
        Assert.Equal(b.Id, moved!.ParentId);
        Assert.Equal(1, moved.SortOrder);
    }

    [Fact]
    public async Task A_move_to_the_root_accepts_null_and_blank()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var child = (await _folders.CreateAsync("Child", a.Id)).Value!;

        Assert.Equal(LibraryFolderUpdateResult.Updated, await _folders.UpdateAsync(child.Id, new LibraryFolderUpdate(null, " ", null)));

        Assert.Null((await _folders.GetAsync(child.Id))!.ParentId);
    }

    [Fact]
    public async Task A_folder_cannot_move_into_itself_or_its_own_subtree()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", a.Id)).Value!;
        var c = (await _folders.CreateAsync("C", b.Id)).Value!;

        Assert.Equal(LibraryFolderUpdateResult.WouldLoop, await _folders.UpdateAsync(a.Id, new LibraryFolderUpdate(null, a.Id, null)));
        Assert.Equal(LibraryFolderUpdateResult.WouldLoop, await _folders.UpdateAsync(a.Id, new LibraryFolderUpdate(null, c.Id, null)));
        Assert.Null((await _folders.GetAsync(a.Id))!.ParentId);
    }

    [Fact]
    public async Task An_order_places_the_folder_among_its_siblings()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;
        var c = (await _folders.CreateAsync("C", null)).Value!;

        await _folders.UpdateAsync(c.Id, new LibraryFolderUpdate(null, null, 0));

        var order = (await _folders.ListAsync()).Select(f => f.Id).ToList();
        Assert.Equal([c.Id, a.Id, b.Id], order);
    }

    [Fact]
    public async Task An_order_past_the_end_puts_the_folder_last()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var b = (await _folders.CreateAsync("B", null)).Value!;

        await _folders.UpdateAsync(a.Id, new LibraryFolderUpdate(null, null, 99));

        var order = (await _folders.ListAsync()).Select(f => f.Id).ToList();
        Assert.Equal([b.Id, a.Id], order);
    }

    [Fact]
    public async Task A_folder_the_trash_holds_is_invisible_and_cannot_be_written()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        await _store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE LibraryFolders SET TrashId = 'entry' WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", a.Id);
            await cmd.ExecuteNonQueryAsync(ct);
            return true;
        });

        Assert.Empty(await _folders.ListAsync());
        Assert.Null(await _folders.GetAsync(a.Id));
        Assert.Equal(LibraryFolderUpdateResult.NotFound, await _folders.UpdateAsync(a.Id, new LibraryFolderUpdate("B", null, null)));
    }

    [Fact]
    public async Task A_parent_the_trash_holds_files_the_new_folder_at_the_root()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        await _store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "UPDATE LibraryFolders SET TrashId = 'entry' WHERE Id = $id;";
            cmd.Parameters.AddWithValue("$id", a.Id);
            await cmd.ExecuteNonQueryAsync(ct);

            var written = await LibraryFolderSql.UpsertAsync(
                conn, tx, new(Guid.NewGuid().ToString(), a.Id, "Orphan", 0, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow), ct);
            Assert.Equal(LibraryFolderWrite.Written, written);
            return true;
        });

        var orphan = Assert.Single(await _folders.ListAsync());
        Assert.Null(orphan.ParentId);
    }

    [Fact]
    public async Task Delete_lifts_direct_children_to_the_root()
    {
        var a = (await _folders.CreateAsync("A", null)).Value!;
        var child = (await _folders.CreateAsync("Child", a.Id)).Value!;

        var deleted = await _store.WriteAsync((conn, tx, ct) => LibraryFolderSql.DeleteAsync(conn, tx, a.Id, ct));

        Assert.True(deleted);
        Assert.Null(await _folders.GetAsync(a.Id));
        Assert.Null((await _folders.GetAsync(child.Id))!.ParentId);
    }

    [Fact]
    public async Task The_schema_version_table_exists_and_starts_empty()
    {
        await _store.InitializeAsync();

        var count = await _store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM LibrarySchemaVersion;";
            return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
        });

        Assert.Equal(0, count);
    }
}
