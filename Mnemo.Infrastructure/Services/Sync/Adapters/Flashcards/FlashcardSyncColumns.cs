using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>How a column's value is stored and how it travels in a body.</summary>
internal enum SyncValueType
{
    Text,
    Integer,
    Real,

    /// <summary>The fields a newer build wrote, carried as a JSON object so they travel intact.</summary>
    Extra,
}

/// <summary>One stored column and the body property it travels as.</summary>
internal sealed record SyncColumn(string Name, SyncValueType Type)
{
    public string Property { get; } = Type == SyncValueType.Extra ? "extra" : JsonNamingPolicy.CamelCase.ConvertName(Name);

    public static SyncColumn Text(string name) => new(name, SyncValueType.Text);

    public static SyncColumn Int(string name) => new(name, SyncValueType.Integer);

    public static SyncColumn Real(string name) => new(name, SyncValueType.Real);

    public static readonly SyncColumn ExtraJson = new("ExtraJson", SyncValueType.Extra);
}

/// <summary>Turns stored rows into body objects and back; a null column is left out of the body.</summary>
internal static class FlashcardSyncColumns
{
    /// <summary>Reads the columns at <paramref name="first"/> onwards, in list order, into an object.</summary>
    public static JsonObject Read(SqliteDataReader reader, IReadOnlyList<SyncColumn> columns, int first = 0)
    {
        var body = new JsonObject();
        for (var i = 0; i < columns.Count; i++)
        {
            var ordinal = first + i;
            if (reader.IsDBNull(ordinal))
                continue;
            var column = columns[i];
            body[column.Property] = column.Type switch
            {
                SyncValueType.Integer => JsonValue.Create(reader.GetInt64(ordinal)),
                SyncValueType.Real => JsonValue.Create(reader.GetDouble(ordinal)),
                SyncValueType.Extra => ParseExtra(reader.GetString(ordinal)),
                _ => JsonValue.Create(reader.GetString(ordinal)),
            };
        }
        return body;
    }

    /// <summary>Binds every column as <c>$p0</c>, <c>$p1</c> and so on, from the body's properties.</summary>
    public static void Bind(SqliteCommand cmd, IReadOnlyList<SyncColumn> columns, JsonObject body)
    {
        for (var i = 0; i < columns.Count; i++)
            cmd.Parameters.AddWithValue(Parameter(i), Value(columns[i], body[columns[i].Property]));
    }

    public static string Parameter(int index) => "$p" + index.ToString(System.Globalization.CultureInfo.InvariantCulture);

    public static string Names(IReadOnlyList<SyncColumn> columns, string? alias = null) =>
        string.Join(", ", columns.Select(c => alias is null ? c.Name : alias + "." + c.Name));

    private static object Value(SyncColumn column, JsonNode? node)
    {
        if (node is null)
            return DBNull.Value;
        return column.Type switch
        {
            SyncValueType.Integer => node.GetValue<long>(),
            SyncValueType.Real => node.GetValue<double>(),
            SyncValueType.Extra => node is JsonObject obj ? obj.ToJsonString() : node.GetValue<string>(),
            _ => node.GetValue<string>(),
        };
    }

    private static JsonNode ParseExtra(string text)
    {
        // Text that is not a JSON object is carried as it is stored, so nothing in it is lost.
        try
        {
            return JsonNode.Parse(text) is JsonObject obj ? obj : JsonValue.Create(text);
        }
        catch (JsonException)
        {
            return JsonValue.Create(text);
        }
    }
}
