using System.Text.Json;

namespace Mnemo.Infrastructure.Tests.Databases;

/// <summary>The cases the web tests read too, from <c>value-vectors.json</c> in the web source tree.</summary>
public static class ValueVectors
{
    private static readonly Lazy<JsonElement> Document = new(Load);

    private static JsonElement Load()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "MnemoApp.sln")))
            directory = directory.Parent;
        if (directory is null)
            throw new InvalidOperationException("MnemoApp.sln was not found above the test output.");

        var path = Path.Combine(directory.FullName, "mnemo-web", "src", "databases", "model", "fixtures", "value-vectors.json");
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        return document.RootElement.Clone();
    }

    public sealed record CellCase(string Name, string Json, bool Valid, string? Canonical, bool HostOnly)
    {
        public override string ToString() => Name;
    }

    public sealed record DateCase(string Name, JsonElement Json, bool Valid)
    {
        public override string ToString() => Name;
    }

    public sealed record OrderCase(string Name, JsonElement A, JsonElement B, string Zone, int Expected)
    {
        public override string ToString() => Name;
    }

    public sealed record InstantCase(string Name, JsonElement Value, string Zone, string Utc)
    {
        public override string ToString() => Name;
    }

    public sealed record TypeCase(string Type, string? ValueTag, bool Known)
    {
        public override string ToString() => Type.Length == 0 ? "(empty)" : Type;
    }

    public sealed record NameCase(string Name, bool Known)
    {
        public override string ToString() => Name.Length == 0 ? "(empty)" : Name;
    }

    public sealed record ConversionCase(string Name, JsonElement Cell, string ToType, JsonElement? Options, JsonElement Expected)
    {
        public override string ToString() => Name;
    }

    public static IEnumerable<object[]> Types() =>
        Document.Value.GetProperty("types").EnumerateArray().Select(e => new object[]
        {
            new TypeCase(
                e.GetProperty("type").GetString()!,
                e.GetProperty("valueTag").ValueKind == JsonValueKind.Null ? null : e.GetProperty("valueTag").GetString(),
                e.GetProperty("known").GetBoolean()),
        });

    public static IEnumerable<object[]> Layouts() => Names("layouts");

    public static IEnumerable<object[]> StatusGroups() => Names("statusGroups");

    private static IEnumerable<object[]> Names(string section) =>
        Document.Value.GetProperty(section).EnumerateArray().Select(e => new object[]
        {
            new NameCase(e.GetProperty("name").GetString()!, e.GetProperty("known").GetBoolean()),
        });

    public static IEnumerable<object[]> Conversions() =>
        Document.Value.GetProperty("conversions").EnumerateArray().Select(e => new object[]
        {
            new ConversionCase(
                e.GetProperty("name").GetString()!,
                e.GetProperty("cell"),
                e.GetProperty("toType").GetString()!,
                e.TryGetProperty("options", out var options) ? options : null,
                e.GetProperty("expected")),
        });

    public sealed record TextCase(string Name, JsonElement Property, JsonElement Row, string Expected)
    {
        public override string ToString() => Name;
    }

    public static IEnumerable<object[]> Texts() =>
        Document.Value.GetProperty("text").EnumerateArray().Select(e => new object[]
        {
            new TextCase(e.GetProperty("name").GetString()!, e.GetProperty("property"), e.GetProperty("row"), e.GetProperty("expected").GetString()!),
        });

    public static IEnumerable<object[]> Cells() =>
        Document.Value.GetProperty("cells").EnumerateArray().Select(e => new object[]
        {
            new CellCase(
                e.GetProperty("name").GetString()!,
                e.GetProperty("json").GetString()!,
                e.GetProperty("valid").GetBoolean(),
                e.GetProperty("canonical").ValueKind == JsonValueKind.Null ? null : e.GetProperty("canonical").GetString(),
                e.TryGetProperty("hostOnly", out var hostOnly) && hostOnly.GetBoolean()),
        });

    public static IEnumerable<object[]> Dates() =>
        Document.Value.GetProperty("dates").EnumerateArray().Select(e => new object[]
        {
            new DateCase(e.GetProperty("name").GetString()!, e.GetProperty("json"), e.GetProperty("valid").GetBoolean()),
        });

    public static IEnumerable<object[]> Orders() =>
        Document.Value.GetProperty("dateOrder").EnumerateArray().Select(e => new object[]
        {
            new OrderCase(
                e.GetProperty("name").GetString()!,
                e.GetProperty("a"),
                e.GetProperty("b"),
                e.GetProperty("zone").GetString()!,
                e.GetProperty("expected").GetInt32()),
        });

    public static IEnumerable<object[]> Instants() =>
        Document.Value.GetProperty("instants").EnumerateArray().Select(e => new object[]
        {
            new InstantCase(
                e.GetProperty("name").GetString()!,
                e.GetProperty("value"),
                e.GetProperty("zone").GetString()!,
                e.GetProperty("utc").GetString()!),
        });
}
