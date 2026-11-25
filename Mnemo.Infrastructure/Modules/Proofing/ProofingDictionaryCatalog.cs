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

/// <summary>One language the proofing surface can read a dictionary for.</summary>
/// <param name="Id">BCP 47 tag, for example <c>en-US</c>.</param>
/// <param name="Name">The English name, carried so a client whose bundle has no entry for this
/// language still has a word to print rather than a key.</param>
/// <param name="Region">The English region name, empty when the language names no region.</param>
/// <param name="Installed">Whether the files are present, so a check for it can be attempted.</param>
/// <param name="Source"><see cref="ProofingLanguageSource.Bundled"/> or <see cref="ProofingLanguageSource.Imported"/>.</param>
/// <param name="Revision">Changes whenever the files behind an imported language are replaced.</param>
/// <param name="AffixPath">Full path to the affix file, or null when the language is not installed.</param>
/// <param name="DictionaryPath">Full path to the word list, or null when the language is not installed.</param>
public sealed record ProofingDictionaryEntry(
    string Id,
    string Name,
    string Region,
    bool Installed,
    string Source,
    string Revision,
    string? AffixPath,
    string? DictionaryPath)
{
    /// <summary>Whether the files ship with the application.</summary>
    public bool Bundled => string.Equals(Source, ProofingLanguageSource.Bundled, StringComparison.Ordinal);
}

/// <summary>
/// The Hunspell dictionaries this install can read: the ones that ship beside the application,
/// listed in a manifest, and the ones the person imported into the data folder.
/// <para>
/// The manifest is the same file the provenance test hashes against, so a bundled language cannot
/// appear here without its source, version and per-file checksums being recorded. The list is an
/// immutable snapshot that <see cref="Reload"/> swaps, so a reader never sees a half-updated one.
/// </para>
/// </summary>
public sealed class ProofingDictionaryCatalog
{
    /// <summary>Folder name under the application directory holding every bundled dictionary.</summary>
    public const string FolderName = "Proofing";

    /// <summary>Folder under the data directory holding imported dictionaries, one folder per language.</summary>
    public const string ImportedFolderName = "Dictionaries";

    /// <summary>Folder under the imported root where an import is written before it is moved into place.</summary>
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

    /// <summary>
    /// Reads specific folders, which is how the tests point at the repository copy and a scratch
    /// data directory. A null <paramref name="dataRoot"/> means nothing can be imported.
    /// </summary>
    public ProofingDictionaryCatalog(string bundledRoot, string? dataRoot = null, ILoggerService? logger = null)
    {
        Root = bundledRoot;
        ImportedRoot = dataRoot is null ? null : Path.Combine(dataRoot, ImportedFolderName);
        _logger = logger;
        ClearStaging();
        _entries = Read();
    }

    /// <summary>The directory the manifest and the per-language folders live in.</summary>
    public string Root { get; }

    /// <summary>The directory imported dictionaries live in, or null when imports are off.</summary>
    public string? ImportedRoot { get; }

    /// <summary>Every language the catalog has files or a record for, bundled first.</summary>
    public IReadOnlyList<ProofingDictionaryEntry> Entries => _entries;

    /// <summary>The tags that can actually be checked.</summary>
    public IReadOnlyList<string> InstalledLanguages =>
        [.. _entries.Where(e => e.Installed).Select(e => e.Id)];

    /// <summary>Looks up one language. Returns null when nothing in the catalog carries that tag.</summary>
    public ProofingDictionaryEntry? Find(string? id) =>
        string.IsNullOrWhiteSpace(id)
            ? null
            : _entries.FirstOrDefault(e => string.Equals(e.Id, id, StringComparison.OrdinalIgnoreCase));

    // Whatever an interrupted import left behind is never read, so it only takes space.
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

    /// <summary>Reads both folders again and swaps the snapshot in, so an import or a removal shows up.</summary>
    public void Reload() => _entries = Read();

    private IReadOnlyList<ProofingDictionaryEntry> Read()
    {
        var bundled = ReadManifest(Root, _logger);
        var imported = ReadImported(ImportedRoot, _logger);

        // An imported dictionary replaces a bundled one with the same tag.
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
            // This runs in the constructor of a singleton that a settings route resolves, so throwing
            // here would answer every settings write with an internal error, not only the proofing ones.
            // A manifest that cannot be read is the same situation as one that is not there: no
            // languages, and the status endpoint says so.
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
        public ManifestArchive? Archive { get; init; }
        public ProofingLicense? License { get; init; }
        public string? LicenseFile { get; init; }
        public Dictionary<string, string> Files { get; init; } = [];
    }

    private sealed class ManifestArchive
    {
        public string Url { get; init; } = string.Empty;
        public string Version { get; init; } = string.Empty;
        public string Sha256 { get; init; } = string.Empty;
        public long SizeBytes { get; init; }
    }
}
