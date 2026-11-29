using System.IO.Compression;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json.Nodes;

namespace Mnemo.SpanFixtureGen;

/// <summary>Regenerate only when span behaviour changes. Never regenerate to make a failing case pass.</summary>
public static class Program
{
    private const ulong DefaultSeed = 20260719UL;
    private const int DefaultCasesPerOp = 500;

    public static void Main(string[] args)
    {
        ulong seed = args.Length > 0 && ulong.TryParse(args[0], out var s) ? s : DefaultSeed;
        int casesPerOp = args.Length > 1 && int.TryParse(args[1], out var c) ? c : DefaultCasesPerOp;
        string outputPath = args.Length > 2 ? Path.GetFullPath(args[2]) : DefaultOutputPath();

        var rng = new SplitMix64(seed);
        var cases = CaseBuilder.BuildAll(ref rng, casesPerOp);

        var root = new JsonObject
        {
            ["seed"] = seed,
            ["casesPerOp"] = casesPerOp,
            ["operations"] = new JsonArray(CaseBuilder.Operations.Select(op => (JsonNode)op).ToArray()),
            ["caseCount"] = cases.Count,
            // Omit a generatedAt timestamp so an unchanged fixture regenerates to the same bytes.
            ["cases"] = cases,
        };

        string json = FixtureJsonWriter.Serialize(root);

        Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);
        using (var fileStream = new FileStream(outputPath, FileMode.Create, FileAccess.Write))
        // A fixed compression level keeps the deflate output stable.
        using (var gzip = new GZipStream(fileStream, CompressionLevel.SmallestSize))
        {
            var jsonBytes = Encoding.UTF8.GetBytes(json);
            gzip.Write(jsonBytes, 0, jsonBytes.Length);
        }

        Console.WriteLine($"Wrote {cases.Count} cases ({casesPerOp}/op x {CaseBuilder.Operations.Length} ops, seed={seed}) to {outputPath}");
    }

    // The source file path stays correct when OutDir moves the build output.
    private static string DefaultOutputPath([CallerFilePath] string sourceFile = "")
    {
        var repoRoot = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(sourceFile)!, ".."));
        return Path.Combine(repoRoot, "mnemo-web", "src", "notes", "model", "fixtures", "span-diff.json.gz");
    }
}
