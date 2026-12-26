using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Host.Tests.Databases.DatabaseHttp;

namespace Mnemo.Host.Tests.Databases;

public sealed class DatabaseStatusUndoTests
{
    private static async Task<DatabaseHttpHarness> ConvertAsync(int count)
    {
        var ids = Enumerable.Range(0, count).Select(i => new { id = $"opt{i:D5}", name = $"Choice {i}" });
        var properties = $$$"""
            [{"id":"title","type":"title"},{"id":"sel11111","type":"select","config":{"options":{{{JsonSerializer.Serialize(ids)}}}}}]
            """;
        var h = await StartWithDatabaseAsync(properties, """[{"id":"vw111111","layout":"table","order":"i"}]""");
        var edited = await ReadAsync(await h.Client.PutAsync("/api/databases/db-1/properties/sel11111", Body("""{"set":{"type":"status"}}""")));
        Assert.Equal(count, edited.GetProperty("previous").GetProperty("options").GetArrayLength());
        return h;
    }

    private static Task<HttpResponseMessage> RestoreAsync(DatabaseHttpHarness h, int count, string from, string to)
    {
        var statusOptionIds = Enumerable.Range(0, count).Select(i => $"opt{i:D5}");
        var change = new { kind = "property", propertyId = "sel11111", expect = new { type = from }, set = new { type = to }, statusOptionIds };
        return h.Client.PostAsync("/api/databases/db-1/schema/restore", Body(JsonSerializer.Serialize(new { changes = new[] { change } })));
    }

    private static async Task<DatabaseProperty> PropertyAsync(DatabaseHttpHarness h) =>
        (await h.Databases.GetAsync("db-1"))!.Properties.Single(p => p.Item?.Id == "sel11111").Item!;

    [Theory]
    [InlineData(999)]
    [InlineData(1000)]
    public async Task A_status_change_restores_all_the_option_groups_in_one_step(int count)
    {
        await using var h = await ConvertAsync(count);

        var undone = await ReadAsync(await RestoreAsync(h, count, "status", "select"));
        Assert.Empty(undone.GetProperty("skipped").EnumerateArray());
        var original = await PropertyAsync(h);
        Assert.Equal("select", original.Type);
        Assert.Equal(count, original.Config!.Options!.Count);
        Assert.All(original.Config.Options, option => Assert.Null(option.Item!.Group));

        var redone = await ReadAsync(await RestoreAsync(h, count, "select", "status"));
        Assert.Empty(redone.GetProperty("skipped").EnumerateArray());
        var changed = await PropertyAsync(h);
        Assert.Equal("status", changed.Type);
        Assert.All(changed.Config!.Options!, option => Assert.Equal("todo", option.Item!.Group));
    }

    [Fact]
    public async Task A_later_group_edit_keeps_the_type_and_all_the_groups_intact()
    {
        await using var h = await ConvertAsync(2);
        await ReadAsync(await h.Client.PutAsync("/api/databases/db-1/properties/sel11111/options/opt00001", Body("""{"set":{"group":"done"}}""")));

        var undo = await ReadAsync(await RestoreAsync(h, 2, "status", "select"));

        Assert.Empty(undo.GetProperty("applied").EnumerateArray());
        var current = await PropertyAsync(h);
        Assert.Equal("status", current.Type);
        Assert.Equal(["todo", "done"], current.Config!.Options!.Select(o => o.Item!.Group));
    }
}
