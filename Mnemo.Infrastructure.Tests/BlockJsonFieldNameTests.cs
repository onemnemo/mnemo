using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Tests;

public class BlockJsonFieldNameTests
{
    private static Block Read(string json) => JsonSerializer.Deserialize<Block>(json)!;

    [Theory]
    [InlineData("""{"Id":"a","SID":"k3m9p","Type":"Text","Spans":[{"Kind":"text","Text":"x","Style":{"Bold":true,"LinkUrl":"u"}}]}""")]
    [InlineData("""{"\u0049d":"a","s\u0049d":"k3m9p","type":"Text","spans":[{"kind":"text","text":"x","style":{"b\u004Fld":true,"linkurl":"u"}}]}""")]
    public void Field_names_match_in_any_casing_and_when_escaped(string json)
    {
        var block = Read(json);

        Assert.Equal("a", block.Id);
        Assert.Equal("k3m9p", block.Sid);
        Assert.Equal(new TextSpan("x", new TextStyle(Bold: true, LinkUrl: "u")), Assert.Single(block.Spans));
    }

    [Fact]
    public void Unformatted_text_is_stored_the_same_way_whatever_the_writer_settings()
    {
        var block = new Block { Id = "a", Spans = [InlineSpan.Plain("x")] };

        var compact = JsonSerializer.Serialize(block);
        var indented = JsonSerializer.Serialize(block, new JsonSerializerOptions { WriteIndented = true });

        Assert.Equal(compact, JsonSerializer.Serialize(JsonDocument.Parse(indented).RootElement));
        Assert.Equal(TextStyle.Default, Assert.IsType<TextSpan>(Assert.Single(Read(compact).Spans)).Style);
        Assert.Contains("\n", JsonSerializer.Serialize(block.Spans[0], new JsonSerializerOptions { WriteIndented = true }));
    }
}
