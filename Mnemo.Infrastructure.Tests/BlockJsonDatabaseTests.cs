using System.Text.Json;
using Mnemo.Core.Formatting;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Tests;

public class BlockJsonDatabaseTests
{
    private static Block Read(string json) => JsonSerializer.Deserialize<Block>(json)!;

    private const string DatabaseBlockJson =
        """{"id":"11111111-2222-3333-4444-555555555555","sid":"k3m9p","type":"Database","order":2,"spans":[{"kind":"text","text":""}],"payload":{"kind":"database","databaseId":"7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11"},"meta":{}}""";

    [Fact]
    public void A_database_block_reads_its_database_id()
    {
        var block = Read(DatabaseBlockJson);

        Assert.Equal(BlockType.Database, block.Type);
        Assert.Null(block.UnknownType);
        Assert.Null(block.UnknownPayloadJson);
        Assert.Equal("7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11", Assert.IsType<DatabasePayload>(block.Payload).DatabaseId);
    }

    [Fact]
    public void A_database_block_round_trips_to_the_same_json()
    {
        using var written = JsonDocument.Parse(JsonSerializer.Serialize(Read(DatabaseBlockJson)));

        Assert.Equal("Database", written.RootElement.GetProperty("type").GetString());
        Assert.Equal(
            """{"kind":"database","databaseId":"7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11"}""",
            written.RootElement.GetProperty("payload").GetRawText());
    }

    [Fact]
    public void A_database_block_written_by_this_build_reads_back_the_same()
    {
        var block = new Block { Type = BlockType.Database, Payload = new DatabasePayload("abc") };

        var copy = Read(JsonSerializer.Serialize(block));

        Assert.Equal(BlockType.Database, copy.Type);
        Assert.Equal(new DatabasePayload("abc"), copy.Payload);
        Assert.Contains("\"payload\":{\"kind\":\"database\",\"databaseId\":\"abc\"}", JsonSerializer.Serialize(block));
    }

    [Fact]
    public void The_type_reads_from_its_ordinal_too()
    {
        var block = Read("""{"id":"a","type":21,"order":0,"spans":[],"payload":{"kind":"database","databaseId":"x"},"meta":{}}""");

        Assert.Equal(BlockType.Database, block.Type);
        Assert.Equal(new DatabasePayload("x"), block.Payload);
    }

    [Theory]
    [InlineData("""{"kind":"database"}""")]
    [InlineData("""{"kind":"database","databaseId":null}""")]
    [InlineData("""{"kind":"database","databaseId":7}""")]
    public void A_missing_or_mistyped_id_reads_as_an_empty_id(string payload)
    {
        var block = Read($$$"""{"id":"a","type":"Database","order":0,"spans":[],"payload":{{{payload}}},"meta":{}}""");

        Assert.Equal(new DatabasePayload(string.Empty), block.Payload);
        Assert.Null(block.UnknownPayloadJson);
        Assert.Contains("\"databaseId\":\"\"", JsonSerializer.Serialize(block));
    }

    [Fact]
    public void The_payload_kind_and_key_read_in_any_case()
    {
        var block = Read("""{"id":"a","type":"database","order":0,"spans":[],"payload":{"kind":"Database","DatabaseId":"x"},"meta":{}}""");

        Assert.Equal(BlockType.Database, block.Type);
        Assert.Equal(new DatabasePayload("x"), block.Payload);
    }

    [Fact]
    public void A_database_block_with_text_spans_reads_with_them_cleared()
    {
        var block = Read("""{"id":"a","type":"Database","order":0,"spans":[{"kind":"text","text":"stale words"}],"payload":{"kind":"database","databaseId":"x"},"meta":{}}""");

        Assert.Single(block.Spans);
        Assert.Equal(string.Empty, InlineSpanText.FlattenDisplay(block.Spans));
        Assert.Equal(new DatabasePayload("x"), block.Payload);
    }
}
