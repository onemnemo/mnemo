using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <param name="Name">The English name is the fallback when a client has no translation for the tag.</param>
public sealed record ProofingDictionaryEntry(
    string Id,
    string Name,
    string Region,
    bool Installed,
    string Source,
    string Revision,
    string? AffixPath,
    string? DictionaryPath);

/// <summary>The list is an immutable snapshot that Reload swaps so readers never see a half-updated one.</summary>
public sealed class ProofingDictionaryCatalog
{
    public const string FolderName = "Proofing";

    public const string ImportedFolderName = "Dictionaries";

    public const string StagingFolderName = ".staging";

    private const string ManifestFileName = "manifest.json";

    private const string LogCategory = "Proofing";

    private static readonly JsonSerializerOptions ManifestJson = new(JsonSerializerDefaults.Web);

    private readonly ILoggerService? _logger;
    private volatile IReadOnlyList<ProofingDictionaryEntry> _entries;

    public ProofingDictionaryCatalog(ILoggerService? logger = null)
        : this(
            Path.Combine(AppContext.BaseDirectory, "Dictionaries", FolderName),
            MnemoAppPaths.GetLocalUserDataRoot(),
            logger)
    {
    }

    public ProofingDictionaryCatalog(string bundledRoot, string? dataRoot = null, ILoggerService? logger = null)
    {
        Root = bundledRoot;
        ImportedRoot = dataRoot is null ? null : Path.Combine(dataRoot, ImportedFolderName);
        _logger = logger;
        ClearStaging();
        _entries = Read();
    }

    public string Root { get; }

    public string? ImportedRoot { get; }

    public IReadOnlyList<ProofingDictionaryEntry> Entries => _entries;

    public IReadOnlyList<string> InstalledLanguages =>
        [.. _entries.Where(e => e.Installed).Select(e => e.Id)];

    public ProofingDictionaryEntry? Find(string? id) =>
        string.IsNullOrWhiteSpace(id)
            ? null
            : _entries.FirstOrDefault(e => string.Equals(e.Id, id, StringComparison.OrdinalIgnoreCase));

    private void ClearStaging()
    {
        if (ImportedRoot is null)
            return;

        var staging = Path.Combine(ImportedRoot, StagingFolderName);
        try
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, recursive: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger?.Log(LogLevel.Warning, LogCategory, $"The import staging folder '{staging}' could not be cleared.", ex);
        }
    }

    public void Reload() => _entries = Read();

    private IReadOnlyList<ProofingDictionaryEntry> Read()
    {
        var bundled = ReadManifest(Root, _logger);
        var imported = ReadImported(ImportedRoot, _logger);

        var replaced = new HashSet<string>(imported.Select(e => e.Id), StringComparer.OrdinalIgnoreCase);
        return [.. bundled.Where(e => !replaced.Contains(e.Id)), .. imported];
    }

    private static List<ProofingDictionaryEntry> ReadImported(string? root, ILoggerService? logger)
    {
        var entries = new List<ProofingDictionaryEntry>();
        if (root is null || !Directory.Exists(root))
            return entries;

        try
        {
            foreach (var directory in Directory.EnumerateDirectories(root).Order(StringComparer.OrdinalIgnoreCase))
            {
                var name = Path.GetFileName(directory);
                if (name.StartsWith('.')
                    || !ProofingLanguageNames.TryParseId(name, out var id)
                    || !string.Equals(id, name, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var affix = Directory.EnumerateFiles(directory, "*.aff").FirstOrDefault();
                var words = Directory.EnumerateFiles(directory, "*.dic").FirstOrDefault();
                if (affix is null || words is null)
                    continue;

                var (language, region) = ProofingLanguageNames.Describe(id);
                var stamp = Math.Max(File.GetLastWriteTimeUtc(affix).Ticks, File.GetLastWriteTimeUtc(words).Ticks);
                entries.Add(new ProofingDictionaryEntry(
                    id,
                    language,
                    region,
                    Installed: true,
                    ProofingLanguageSource.Imported,
                    stamp.ToString("x"),
                    affix,
                    words));
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.Log(LogLevel.Error, LogCategory, $"The imported dictionaries at '{root}' could not be listed.", ex);
        }

        return entries;
    }

    private static List<ProofingDictionaryEntry> ReadManifest(string root, ILoggerService? logger)
    {
        var manifestPath = Path.Combine(root, ManifestFileName);
        if (!File.Exists(manifestPath))
            return [];

        ManifestFile? manifest;
        try
        {
            manifest = JsonSerializer.Deserialize<ManifestFile>(File.ReadAllText(manifestPath), ManifestJson);
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            // Throwing here would fail every settings write because this runs in a singleton constructor.
            logger?.Log(LogLevel.Error, LogCategory, $"The proofing dictionary manifest at '{manifestPath}' could not be read.", ex);
            return [];
        }

        var entries = new List<ProofingDictionaryEntry>();
        foreach (var language in manifest?.Languages ?? [])
        {
            if (string.IsNullOrWhiteSpace(language.Id))
                continue;

            var directory = Path.Combine(root, language.Id);
            var affix = language.Files.Keys.FirstOrDefault(f => f.EndsWith(".aff", StringComparison.OrdinalIgnoreCase));
            var words = language.Files.Keys.FirstOrDefault(f => f.EndsWith(".dic", StringComparison.OrdinalIgnoreCase));

            var affixPath = affix is null ? null : Path.Combine(directory, affix);
            var wordsPath = words is null ? null : Path.Combine(directory, words);
            var installed = affixPath is not null && wordsPath is not null
                && File.Exists(affixPath) && File.Exists(wordsPath);

            entries.Add(new ProofingDictionaryEntry(
                language.Id,
                language.Name ?? language.Id,
                language.Region ?? string.Empty,
                installed,
                ProofingLanguageSource.Bundled,
                "0",
                installed ? affixPath : null,
                installed ? wordsPath : null));
        }

        return entries;
    }

    private sealed class ManifestFile
    {
        [JsonPropertyName("languages")]
        public List<ManifestLanguage> Languages { get; init; } = [];
    }

    private sealed class ManifestLanguage
    {
        public string Id { get; init; } = string.Empty;
        public string? Name { get; init; }
        public string? Region { get; init; }
        public Dictionary<string, string> Files { get; init; } = [];
    }
}
