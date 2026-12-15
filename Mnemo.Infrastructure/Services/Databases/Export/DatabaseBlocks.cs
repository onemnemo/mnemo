using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Databases.Export;

/// <summary>
/// Turns each Database block into what a reader of a file sees: the database's title in bold for an inline database,
/// then a table with a header row. Markdown and PDF then write it as they write any table, escaping included.
/// </summary>
public static class DatabaseBlocks
{
    /// <summary>
    /// A copy of <paramref name="blocks"/> with every Database block that has a table in <paramref name="tables"/>
    /// replaced, nested blocks included. A Database block with no table is left as it is. The input is not changed,
    /// and is returned as it is when it holds nothing to replace.
    /// </summary>
    public static IReadOnlyList<Block> Expand(IReadOnlyList<Block> blocks, IReadOnlyDictionary<string, DatabaseTable>? tables)
    {
        ArgumentNullException.ThrowIfNull(blocks);
        if (tables is not { Count: > 0 } || !Contains(blocks, tables))
            return blocks;

        var copy = JsonSerializer.Deserialize<List<Block>>(JsonSerializer.Serialize(blocks)) ?? [];
        return Replace(copy, tables);
    }

    private static bool Contains(IEnumerable<Block> blocks, IReadOnlyDictionary<string, DatabaseTable> tables) =>
        blocks.Any(block => (block.Payload is DatabasePayload payload && tables.ContainsKey(payload.DatabaseId))
            || (block.Children is { Count: > 0 } children && Contains(children, tables)));

    private static List<Block> Replace(List<Block> blocks, IReadOnlyDictionary<string, DatabaseTable> tables)
    {
        var result = new List<Block>(blocks.Count);
        foreach (var block in blocks.OrderBy(block => block.Order))
        {
            if (block.Type == BlockType.Database && block.Payload is DatabasePayload payload && tables.TryGetValue(payload.DatabaseId, out var table))
            {
                if (!string.IsNullOrWhiteSpace(table.Title))
                    result.Add(new Block { Type = BlockType.Text, Spans = [new TextSpan(table.Title.Trim(), new TextStyle(Bold: true))] });
                if (table.Header.Count > 0)
                    result.Add(TableOf(table));
                if (!string.IsNullOrWhiteSpace(table.Note))
                    result.Add(new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain(table.Note)] });
                continue;
            }

            if (block.Children is { Count: > 0 } children)
                block.Children = Replace(children, tables);
            result.Add(block);
        }

        for (var i = 0; i < result.Count; i++)
            result[i].Order = i;
        return result;
    }

    private static Block TableOf(DatabaseTable table)
    {
        var width = table.Header.Count;
        var rows = new List<Block>(table.Rows.Count + 1) { Row(table.Header, width, 0) };
        for (var i = 0; i < table.Rows.Count; i++)
            rows.Add(Row(table.Rows[i], width, i + 1));
        return new Block
        {
            Type = BlockType.Table,
            Payload = new TablePayload(Enumerable.Repeat(1d, width).ToList(), [true], []),
            Children = rows,
        };
    }

    private static Block Row(IReadOnlyList<string> values, int width, int order) => new()
    {
        Type = BlockType.TableRow,
        Order = order,
        Children = Enumerable.Range(0, width).Select(i => new Block
        {
            Type = BlockType.TableCell,
            Order = i,
            Payload = new TableCellPayload(),
            Spans = [InlineSpan.Plain(i < values.Count ? values[i] : string.Empty)],
        }).ToList(),
    };
}
