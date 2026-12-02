using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Tests.Databases.ValueVectors;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class ValueVectorTests
{
    [Theory]
    [MemberData(nameof(ValueVectors.Cells), MemberType = typeof(ValueVectors))]
    public void A_cell_decodes_as_the_vector_says_and_writes_its_canonical_text(CellCase vector)
    {
        var cell = CellValueCodec.Decode(vector.Json);

        Assert.Equal(vector.Valid, cell is not RawCell);
        if (vector.Canonical is null)
            return;

        var text = CellValueCodec.Encode(cell);
        Assert.Equal(vector.Canonical, text);
        Assert.Equal(text, CellValueCodec.Encode(CellValueCodec.Decode(text)));
    }

    [Theory]
    [MemberData(nameof(ValueVectors.Dates), MemberType = typeof(ValueVectors))]
    public void A_date_value_is_valid_as_the_vector_says(DateCase vector)
    {
        Assert.Equal(vector.Valid, DateValueCodec.TryDecode(vector.Json, out var value));
        if (vector.Valid)
            Assert.True(DateValueCodec.IsValid(value));
    }

    [Theory]
    [MemberData(nameof(ValueVectors.Orders), MemberType = typeof(ValueVectors))]
    public void Two_date_values_order_as_the_vector_says(OrderCase vector)
    {
        Assert.True(DateValueCodec.TryDecode(vector.A, out var a));
        Assert.True(DateValueCodec.TryDecode(vector.B, out var b));

        Assert.Equal(vector.Expected, Math.Sign(DateValueCodec.Compare(a, b, vector.Zone)));
        Assert.Equal(-vector.Expected, Math.Sign(DateValueCodec.Compare(b, a, vector.Zone)));
    }

    [Theory]
    [MemberData(nameof(ValueVectors.Instants), MemberType = typeof(ValueVectors))]
    public void A_date_value_starts_at_the_instant_the_vector_says(InstantCase vector)
    {
        Assert.True(DateValueCodec.TryDecode(vector.Value, out var value));

        Assert.Equal(vector.Utc, DateValueCodec.FormatInstant(DateValueCodec.StartInstantTicks(value, vector.Zone)));
    }

    [Fact]
    public void The_vectors_cover_every_group()
    {
        Assert.NotEmpty(ValueVectors.Cells());
        Assert.NotEmpty(ValueVectors.Dates());
        Assert.NotEmpty(ValueVectors.Orders());
        Assert.NotEmpty(ValueVectors.Instants());
    }

    [Fact]
    public void Time_zones_resolve_on_this_machine()
    {
        // IANA ids need ICU. A machine without it would answer every wall time in UTC, and the
        // vectors would fail for a reason that has nothing to do with the codec.
        Assert.True(DateValueCodec.TryDecode(JsonDocument.Parse("""{"start":"2026-07-15T12:00","tz":"Europe/Oslo"}""").RootElement, out var value));
        Assert.Equal("2026-07-15T10:00:00.000Z", DateValueCodec.FormatInstant(DateValueCodec.StartInstantTicks(value, "UTC")));
    }
}
