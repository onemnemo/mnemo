using System.Text.Json;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>The cases the web tests read too, from <c>schema-vectors.json</c> in the web source tree.</summary>
public static class SchemaVectors
{
    private static readonly Lazy<JsonElement> Document = new(Load);

    private static JsonElement Load()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "MnemoApp.sln")))
            directory = directory.Parent;
        if (directory is null)
            throw new InvalidOperationException("MnemoApp.sln was not found above the test output.");

        var path = Path.Combine(directory.FullName, "mnemo-web", "src", "databases", "model", "fixtures", "schema-vectors.json");
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        return document.RootElement.Clone();
    }

    /// <summary>
    /// One element and what it must decode to. <paramref name="Expect"/> is the whole vector and holds the optional
    /// keys.
    /// </summary>
    public sealed record SchemaCase(string Name, JsonElement Json, bool Valid, JsonElement Expect)
    {
        public override string ToString() => Name;
    }

    public static IEnumerable<object[]> Properties() => Cases("properties");

    public static IEnumerable<object[]> Views() => Cases("views");

    private static IEnumerable<object[]> Cases(string section) =>
        Document.Value.GetProperty(section).EnumerateArray().Select(e => new object[]
        {
            new SchemaCase(e.GetProperty("name").GetString()!, e.GetProperty("json"), e.GetProperty("valid").GetBoolean(), e),
        });
}
