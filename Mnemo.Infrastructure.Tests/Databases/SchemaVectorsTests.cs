using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Tests.Databases.SchemaVectors;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class SchemaVectorsTests
{
    [Theory]
    [MemberData(nameof(SchemaVectors.Properties), MemberType = typeof(SchemaVectors))]
    public void A_property_decodes_or_stays_raw_as_the_vector_says(SchemaCase vector)
    {
        var element = Assert.Single(DatabaseSchemaCodec.DecodeProperties($"[{vector.Json.GetRawText()}]"));

        Assert.Equal(vector.Valid, !element.IsRaw);
        if (element.IsRaw)
        {
            AssertSameJson(vector.Json, element.Raw!.Value);
            return;
        }

        var property = element.Item!;
        Assert.Equal(vector.Expect.GetProperty("id").GetString(), property.Id);
        if (vector.Expect.TryGetProperty("type", out var type))
            Assert.Equal(type.GetString(), property.Type);
        if (vector.Expect.TryGetProperty("deleted", out var deleted))
            Assert.Equal(deleted.GetBoolean(), property.Deleted);
        if (vector.Expect.TryGetProperty("description", out var description))
            Assert.Equal(description.GetString(), property.Description);
        if (vector.Expect.TryGetProperty("decimals", out var decimals))
            Assert.Equal(decimals.GetInt32(), property.Config?.Decimals);
        if (vector.Expect.TryGetProperty("currency", out var currency))
            Assert.Equal(currency.GetString(), property.Config?.Currency);
        if (vector.Expect.TryGetProperty("unit", out var unit))
            Assert.Equal(unit.GetString(), property.Config?.Unit);
        if (vector.Expect.TryGetProperty("options", out var options))
            Assert.Equal(Kinds(options), property.Config!.Options!.Select(o => o.IsRaw ? "raw" : "item"));
    }

    [Theory]
    [MemberData(nameof(SchemaVectors.Views), MemberType = typeof(SchemaVectors))]
    public void A_view_decodes_or_stays_raw_as_the_vector_says(SchemaCase vector)
    {
        var element = Assert.Single(DatabaseSchemaCodec.DecodeViews($"[{vector.Json.GetRawText()}]"));

        Assert.Equal(vector.Valid, !element.IsRaw);
        if (element.IsRaw)
        {
            AssertSameJson(vector.Json, element.Raw!.Value);
            return;
        }

        var view = element.Item!;
        Assert.Equal(vector.Expect.GetProperty("id").GetString(), view.Id);
        if (vector.Expect.TryGetProperty("layout", out var layout))
            Assert.Equal(layout.GetString(), view.Layout);
        if (vector.Expect.TryGetProperty("order", out var order))
            Assert.Equal(order.GetString(), view.Order);
        if (vector.Expect.TryGetProperty("ownerBlockId", out var owner))
            Assert.Equal(owner.GetString(), view.OwnerBlockId);
        if (vector.Expect.TryGetProperty("visible", out var visible))
            Assert.Equal(visible.EnumerateArray().Select(v => v.GetString()), view.Visible);
        if (vector.Expect.TryGetProperty("widths", out var widths))
            Assert.Equal(widths.EnumerateObject().ToDictionary(w => w.Name, w => w.Value.GetDouble()), view.Widths);
        if (vector.Expect.TryGetProperty("calcs", out var calcs))
            Assert.Equal(calcs.EnumerateObject().ToDictionary(c => c.Name, c => c.Value.GetString()), view.Calcs);
        if (vector.Expect.TryGetProperty("showIcon", out var showIcon))
            Assert.Equal(showIcon.GetBoolean(), view.ShowIcon);

        if (vector.Expect.TryGetProperty("group", out var group))
        {
            Assert.Equal(group.GetProperty("propertyId").GetString(), view.Group!.PropertyId);
            Assert.Equal(group.TryGetProperty("hideEmpty", out var hide) ? hide.GetBoolean() : null, view.Group.HideEmpty);
            Assert.Equal(group.TryGetProperty("hidden", out var hidden) ? hidden.EnumerateArray().Select(k => k.GetString()!).ToList() : null, view.Group.Hidden);
        }
        else
        {
            Assert.Null(view.Group);
        }

        if (vector.Expect.TryGetProperty("filters", out var filters))
        {
            var expected = filters.EnumerateArray().ToList();
            Assert.Equal(expected.Select(f => f.GetProperty("kind").GetString()), view.Filters!.Select(f => f.IsRaw ? "raw" : "item"));
            for (var i = 0; i < expected.Count; i++)
            {
                if (view.Filters![i].Item is not { } filter)
                    continue;
                var hasValue = expected[i].GetProperty("hasValue").GetBoolean();
                Assert.Equal(hasValue, filter.Value is not null);
                if (hasValue)
                    AssertSameJson(expected[i].GetProperty("value"), filter.Value!.Value);
            }
        }

        if (vector.Expect.TryGetProperty("sorts", out var sorts))
            Assert.Equal(Kinds(sorts), view.Sorts!.Select(s => s.IsRaw ? "raw" : "item"));
    }

    [Fact]
    public void Calcs_and_showIcon_are_written_back_as_read()
    {
        const string json = """[{"id":"v1","group":null,"calcs":{"a":"sum","b":"count_all"},"showIcon":false,"ownerBlockId":null}]""";

        var views = DatabaseSchemaCodec.DecodeViews(json);

        Assert.Equal(json, DatabaseSchemaCodec.EncodeViews(views));
    }

    [Fact]
    public void The_vectors_are_not_empty()
    {
        Assert.NotEmpty(SchemaVectors.Properties());
        Assert.NotEmpty(SchemaVectors.Views());
    }

    private static IEnumerable<string?> Kinds(JsonElement list) => list.EnumerateArray().Select(k => k.GetString());

    private static void AssertSameJson(JsonElement expected, JsonElement actual) =>
        Assert.True(JsonElement.DeepEquals(expected, actual), $"Expected {expected.GetRawText()} but got {actual.GetRawText()}.");
}
