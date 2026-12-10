using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Services;

namespace Mnemo.Infrastructure.Tests;

public sealed class StorageJsonTests : IAsyncLifetime
{
    private sealed record Sample(string Title, int Count);

    private readonly SqliteConnection _connection = new("Data Source=:memory:");

    public async Task InitializeAsync()
    {
        await _connection.OpenAsync();
        await RunAsync("CREATE TABLE Storage (Key TEXT PRIMARY KEY, Value TEXT)");
    }

    public async Task DisposeAsync() => await _connection.DisposeAsync();

    private async Task<object?> RunAsync(string sql)
    {
        await using var command = _connection.CreateCommand();
        command.CommandText = sql;
        return await command.ExecuteScalarAsync();
    }

    [Fact]
    public async Task Stores_the_same_text_a_string_write_stores()
    {
        var value = new Sample("smørbrød 🧠 \"quoted\"", 3);
        await StorageJson.WriteAsync(_connection, null, "a", StorageJson.ToBytes(value), CancellationToken.None);

        Assert.Equal("text", await RunAsync("SELECT typeof(Value) FROM Storage WHERE Key = 'a'"));
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(value), await RunAsync("SELECT Value FROM Storage WHERE Key = 'a'"));
        Assert.Equal(value.Title, await RunAsync("SELECT json_extract(Value, '$.Title') FROM Storage WHERE Key = 'a'"));

        var (found, read) = await StorageJson.ReadAsync<Sample>(_connection, null, "a", CancellationToken.None);
        Assert.True(found);
        Assert.Equal(value, read);
    }

    [Fact]
    public async Task Reads_text_written_as_a_string()
    {
        await RunAsync("INSERT INTO Storage VALUES ('old', '{\"Title\":\"blåbær\",\"Count\":7}')");
        var (_, read) = await StorageJson.ReadAsync<Sample>(_connection, null, "old", CancellationToken.None);
        Assert.Equal(new Sample("blåbær", 7), read);
    }

    [Fact]
    public async Task Finds_nothing_for_a_missing_or_null_row()
    {
        await RunAsync("INSERT INTO Storage VALUES ('empty', NULL)");
        Assert.False((await StorageJson.ReadAsync<Sample>(_connection, null, "empty", CancellationToken.None)).Found);
        Assert.False((await StorageJson.ReadAsync<Sample>(_connection, null, "missing", CancellationToken.None)).Found);
    }
}
