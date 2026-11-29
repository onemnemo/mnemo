using System;
using System.IO;
using System.Linq;

namespace Mnemo.Infrastructure.Tests.Proofing;

internal static class ProofingDictionaryFiles
{
    public static string BundledRoot => Path.Combine(AppContext.BaseDirectory, "Dictionaries", "Proofing");

    public static string NewDataRoot()
    {
        var root = Path.Combine(Path.GetTempPath(), $"mnemo_dict_{Guid.NewGuid():N}");
        Directory.CreateDirectory(root);
        return root;
    }

    public static byte[] Affix() => "SET UTF-8\n"u8.ToArray();

    public static byte[] Words(params string[] words) =>
        System.Text.Encoding.UTF8.GetBytes($"{words.Length}\n{string.Join("\n", words)}\n");

    public static string WriteImported(string dataRoot, string id, string stem, params string[] words)
    {
        var folder = Path.Combine(dataRoot, "Dictionaries", id);
        Directory.CreateDirectory(folder);
        File.WriteAllBytes(Path.Combine(folder, stem + ".aff"), Affix());
        File.WriteAllBytes(Path.Combine(folder, stem + ".dic"), Words(words));
        return folder;
    }
}
