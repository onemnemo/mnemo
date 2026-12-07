using System.Text.Json;
using Mnemo.Host.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using Xunit;

namespace Mnemo.Host.Tests.Databases;

public sealed class SchemaPreviousTests
{
    [Fact]
    public void An_edit_to_a_property_with_many_options_does_not_compare_them_all_with_each_other()
    {
        const int count = 5000;
        var ids = Enumerable.Range(0, count).Select(i => $"opt{i:D5}").ToList();
        var before = Record("Pick", ids);
        var moved = ids[0];
        var after = Record("Chosen", [.. ids.Skip(1), moved]);

        var start = GC.GetAllocatedBytesForCurrentThread();
        var previous = SchemaPrevious.Describe(before, after)!;
        var allocated = GC.GetAllocatedBytesForCurrentThread() - start;

        Assert.Equal("Pick", (string?)previous["properties"]![0]!["fields"]!["name"]);
        var option = Assert.Single(previous["options"]!.AsArray())!;
        Assert.Equal(moved, (string?)option["optionId"]);
        Assert.True(option["fields"]!.AsObject().ContainsKey(SchemaPrevious.AfterOptionId));
        Assert.Null(option["fields"]![SchemaPrevious.AfterOptionId]);
        // Comparing every pair takes 4 bytes for each, which is 100 MB here.
        Assert.True(allocated < 60_000_000, $"{allocated:N0} bytes");
    }

    [Fact]
    public void As_many_options_as_possible_keep_their_place()
    {
        var random = new Random(7);
        for (var round = 0; round < 500; round++)
        {
            var first = Enumerable.Range(0, random.Next(0, 9)).Select(i => $"o{i}").ToArray();
            var second = first.ToArray();
            random.Shuffle(second);

            var kept = SchemaPrevious.LongestCommonOrder(first, second);

            Assert.Equal(second.Where(kept.Contains), first.Where(kept.Contains));
            Assert.Equal(LongestByTrying(first, second), kept.Count);
        }
    }

    private static int LongestByTrying(string[] first, string[] second)
    {
        var longest = 0;
        for (var mask = 0; mask < 1 << first.Length; mask++)
        {
            var picked = first.Where((_, i) => (mask & (1 << i)) != 0).ToArray();
            if (picked.Length > longest && second.Where(picked.Contains).SequenceEqual(picked))
                longest = picked.Length;
        }

        return longest;
    }

    private static DatabaseRecord Record(string name, IEnumerable<string> optionIds)
    {
        var options = optionIds.Select(id => new { id, name = id });
        var properties = JsonSerializer.Serialize(new[] { new { id = "sel11111", name, type = "select", config = new { options } } });
        return new DatabaseRecord(
            "db-1", "host", DatabaseNames.PlacementPage, string.Empty,
            DatabaseSchemaCodec.DecodeProperties(properties), DatabaseSchemaCodec.DecodeViews("[]"), default, default);
    }
}
