using System.Text;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>
/// The per-note halves follow the notes payload's renames on import and a note under a fresh id keeps its own languages.
/// </summary>
public sealed class ProofingMnemoPayloadHandler : IMnemoPayloadHandler
{
    private const string FileName = "proofing.json";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IPersonalDictionaryService _personal;
    private readonly INoteLanguageService _noteLanguages;
    private readonly INoteIgnoreService _noteIgnores;

    public ProofingMnemoPayloadHandler(
        IPersonalDictionaryService personal,
        INoteLanguageService noteLanguages,
        INoteIgnoreService noteIgnores)
    {
        _personal = personal;
        _noteLanguages = noteLanguages;
        _noteIgnores = noteIgnores;
    }

    public string PayloadType => "proofing";

    public IReadOnlyCollection<string> ImportsAfter { get; } = ["notes"];

    public async Task<MnemoPayloadExportData> ExportAsync(
        MnemoPayloadExportContext context,
        CancellationToken cancellationToken = default)
    {
        var words = await _personal.ListAsync(cancellationToken).ConfigureAwait(false);
        var languages = await _noteLanguages.GetAllAsync(cancellationToken).ConfigureAwait(false);
        var ignores = await _noteIgnores.GetAllAsync(cancellationToken).ConfigureAwait(false);

        // Per-note choices are limited to the notes in the package. Only a full backup carries the dictionary because it belongs to the whole profile.
        var selectedNotes = ResolveSelectedNoteIds(context.Options);
        var payloadWords = IsShareShaped(context.Options)
            ? []
            : words
                .Select(w => new ProofingPayloadWord { Word = w.Word, Language = w.Language, AddedAt = w.AddedAt })
                .ToList();
        var payloadLanguages = languages
            .Where(pair => selectedNotes.Count == 0 || selectedNotes.Contains(pair.Key))
            .ToDictionary(
                pair => pair.Key,
                pair => new ProofingPayloadNoteLanguages { Mode = pair.Value.Mode, Languages = [.. pair.Value.Languages] },
                StringComparer.Ordinal);
        var payloadIgnores = ignores
            .Where(pair => selectedNotes.Count == 0 || selectedNotes.Contains(pair.Key))
            .ToDictionary(pair => pair.Key, pair => pair.Value.ToArray(), StringComparer.Ordinal);

        var snapshot = new ProofingPayloadSnapshot
        {
            PersonalWords = payloadWords,
            NoteLanguages = payloadLanguages,
            NoteIgnores = payloadIgnores
        };

        return new MnemoPayloadExportData
        {
            ItemCount = payloadWords.Count + payloadLanguages.Count + payloadIgnores.Count,
            SchemaVersion = 1,
            Files = new Dictionary<string, byte[]>
            {
                [FileName] = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(snapshot, JsonOptions))
            }
        };
    }

    public async Task<MnemoPayloadImportResult> ImportAsync(
        MnemoPayloadImportContext context,
        CancellationToken cancellationToken = default)
    {
        if (!context.Files.TryGetValue(FileName, out var bytes))
            return new MnemoPayloadImportResult { Warnings = { TransferWarning.Of("ProofingPayloadMissingFile") } };

        var snapshot = JsonSerializer.Deserialize<ProofingPayloadSnapshot>(bytes, JsonOptions)
            ?? new ProofingPayloadSnapshot();

        // An explicit null deserializes to null rather than the initializer and each member falls back on its own.
        var personalWords = snapshot.PersonalWords ?? [];
        var noteLanguages = snapshot.NoteLanguages ?? [];
        var noteIgnores = snapshot.NoteIgnores ?? [];

        var result = new MnemoPayloadImportResult();
        var storedNoteIds = MnemoIdKinds.Of(context.RemappedIds, MnemoIdKinds.Notes);
        // If every note was skipped there is no id map. Only a standalone proofing payload can use the original ids.
        var includesNotes = context.Manifest.Entries.Any(e => string.Equals(e.PayloadType, MnemoIdKinds.Notes, StringComparison.OrdinalIgnoreCase));

        string? StoredNoteId(string id)
        {
            if (storedNoteIds.TryGetValue(id, out var stored))
                return stored;
            return includesNotes ? null : id;
        }

        // A word added since the backup is never taken back.
        var wordsSkipped = 0;
        foreach (var word in personalWords)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (word is null || string.IsNullOrWhiteSpace(word.Word))
            {
                wordsSkipped++;
                result.SkippedCount++;
                continue;
            }

            var outcome = await _personal.AddAsync(word.Word, word.Language, cancellationToken).ConfigureAwait(false);
            switch (outcome)
            {
                case PersonalWordAddResult.Added:
                    result.ImportedCount++;
                    break;
                case PersonalWordAddResult.AlreadyPresent:
                    result.DuplicatedCount++;
                    break;
                default:
                    wordsSkipped++;
                    result.SkippedCount++;
                    break;
            }
        }

        // Counted apart from the running total that the per-note loops also raise. Warning on the total would show a number the result never shows.
        if (wordsSkipped > 0)
            result.Warnings.Add(TransferWarning.Plural("ProofingWordsSkipped", wordsSkipped));

        foreach (var (packagedNoteId, entry) in noteLanguages)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (entry is null || string.IsNullOrWhiteSpace(entry.Mode))
                continue;

            var stored = StoredNoteId(packagedNoteId) is { } noteId && await _noteLanguages
                .SetAsync(noteId, new NoteLanguageEntry(entry.Mode, entry.Languages ?? []), cancellationToken)
                .ConfigureAwait(false);
            if (stored)
                result.ImportedCount++;
            else
                result.SkippedCount++;
        }

        foreach (var (packagedNoteId, words) in noteIgnores)
        {
            if (words is null)
                continue;

            var noteId = StoredNoteId(packagedNoteId);
            foreach (var word in words)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (string.IsNullOrWhiteSpace(word))
                    continue;

                var stored = noteId is not null && await _noteIgnores.AddAsync(noteId, word, cancellationToken).ConfigureAwait(false);
                if (stored)
                    result.ImportedCount++;
                else
                    result.SkippedCount++;
            }
        }

        return result;
    }

    private static bool IsShareShaped(MnemoPackageExportOptions options) =>
        !string.Equals(options.Kind, MnemoPackageKinds.Backup, StringComparison.OrdinalIgnoreCase)
        && options.PayloadOptions.ContainsKey(MnemoPayloadOptionKeys.NoteIds);

    private static HashSet<string> ResolveSelectedNoteIds(MnemoPackageExportOptions options)
    {
        if (options.PayloadOptions.TryGetValue(MnemoPayloadOptionKeys.NoteIds, out var value) && value is IEnumerable<string> ids)
            return new HashSet<string>(ids.Where(id => !string.IsNullOrWhiteSpace(id)), StringComparer.Ordinal);
        return new HashSet<string>(StringComparer.Ordinal);
    }

    /// <summary>Members are nullable since an explicit null in the file bypasses the initializer.</summary>
    private sealed class ProofingPayloadSnapshot
    {
        public List<ProofingPayloadWord>? PersonalWords { get; set; }
        public Dictionary<string, ProofingPayloadNoteLanguages>? NoteLanguages { get; set; }
        public Dictionary<string, string[]>? NoteIgnores { get; set; }
    }

    private sealed class ProofingPayloadWord
    {
        public string Word { get; set; } = string.Empty;
        public string? Language { get; set; }
        public DateTimeOffset AddedAt { get; set; }
    }

    private sealed class ProofingPayloadNoteLanguages
    {
        public string Mode { get; set; } = string.Empty;
        public string[]? Languages { get; set; }
    }
}
