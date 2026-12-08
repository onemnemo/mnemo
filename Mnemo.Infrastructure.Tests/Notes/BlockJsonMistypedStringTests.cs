using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Tests.Notes;

public sealed class BlockJsonMistypedStringTests
{
    private static Block Read(string json) => JsonSerializer.Deserialize<Block>(json)!;

    [Theory]
    [InlineData("""{"id":7,"type":"Text","spans":[]}""")]
    [InlineData("""{"id":"a","type":"Text","spans":[{"kind":5,"text":"x"}]}""")]
    [InlineData("""{"id":"a","type":"Text","spans":[{"kind":"text","text":{}}]}""")]
    [InlineData("""{"id":"a","type":"Text","spans":[{"kind":"equation","latex":1}]}""")]
    [InlineData("""{"id":"a","type":"Text","inlineRuns":[{"text":2}]}""")]
    [InlineData("""{"id":"a","type":"Equation","payload":{"kind":"equation","latex":1}}""")]
    [InlineData("""{"id":"a","type":"Image","payload":{"kind":"image","path":1,"alt":2,"align":3}}""")]
    [InlineData("""{"id":"a","type":"Code","payload":{"kind":"code","language":1,"source":[]}}""")]
    [InlineData("""{"id":"a","type":"Sketch","payload":{"kind":"sketch","align":false}}""")]
    [InlineData("""{"id":"a","type":"Callout","payload":{"kind":"callout","emoji":1,"tone":2}}""")]
    public void AMistypedStringFieldDoesNotFailTheBlock(string json)
    {
        Assert.NotEmpty(Read(json).Id);
    }

    [Fact]
    public void AMistypedFieldFallsBackAndItsNeighboursSurvive()
    {
        var block = Read("""{"id":"a","type":"Image","payload":{"kind":"image","path":"a.png","alt":2,"align":3,"width":120}}""");

        Assert.Equal(new ImagePayload("a.png", string.Empty, 120), block.Payload);
    }

    [Fact]
    public void ChildrenThatAreNotObjectsAreSkipped()
    {
        var block = Read("""{"id":"a","type":"Text","children":[1,null,"x",{"id":"b","type":"Text","spans":[]}]}""");

        Assert.Equal("b", Assert.Single(block.Children!).Id);
    }

    [Fact]
    public void APayloadWhoseKindIsNotAStringIsWrittenBackAsItArrived()
    {
        var block = Read("""{"id":"a","type":"Image","payload":{"kind":4,"path":"a.png"}}""");

        Assert.Contains("\"path\":\"a.png\"", JsonSerializer.Serialize(block));
    }
}
