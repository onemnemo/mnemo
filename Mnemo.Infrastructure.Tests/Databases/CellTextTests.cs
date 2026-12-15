using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Tests.Databases.ValueVectors;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class CellTextTests
{
    [Theory]
    [MemberData(nameof(ValueVectors.Texts), MemberType = typeof(ValueVectors))]
    public void Writes_the_shared_text(TextCase vector)
    {
        var property = DatabaseSchemaCodec.DecodeProperties("[" + vector.Property.GetRawText() + "]")[0].Item!;
        var row = vector.Row;
        var values = CellValueCodec.DecodeValues(row.GetProperty("values").GetRawText());
        var parsed = new DatabaseRow("n1", "d1", "a0", values, Stamp(row, "updatedAt")!.Value)
        {
            Title = row.GetProperty("title").GetString()!,
            CreatedAt = Stamp(row, "createdAt"),
            ModifiedAt = Stamp(row, "modifiedAt"),
        };

        Assert.Equal(vector.Expected, CellText.Of(property, parsed));
    }

    private static DateTimeOffset? Stamp(JsonElement row, string name) =>
        row.GetProperty(name).ValueKind == JsonValueKind.Null ? null : DateTimeOffset.Parse(row.GetProperty(name).GetString()!, System.Globalization.CultureInfo.InvariantCulture);
}
