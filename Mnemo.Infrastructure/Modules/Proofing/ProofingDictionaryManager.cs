using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services;
using Mnemo.Core.Services.Proofing;
using WeCantSpell.Hunspell;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>
/// Keeps dictionaries the person imported under <c>Dictionaries/&lt;id&gt;</c> in the data folder.
/// <para>
/// An import is written to a staging folder first, test-loaded, and only then moved into place, so
/// a bad file never replaces a working dictionary. A dictionary that is replaced is moved aside
/// before the new one moves in and deleted after. One lock covers imports and removals, so two of
/// them cannot move the same folder.
/// </para>
/// </summary>
public sealed class ProofingDictionaryManager : IProofingDictionaryManager
{
    private const string AffixExtension = ".aff";
    private const string WordsExtension = ".dic";
    private const string LogCategory = "Proofing";

    private readonly ProofingDictionaryCatalog _catalog;
    private readonly IProofingEngineRegistry _engines;
    private readonly IProofingService _proofing;
    private readonly INoteLanguageService _noteLanguages;
    private readonly ILoggerService _logger;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public ProofingDictionaryManager(
        ProofingDictionaryCatalog catalog,
        IProofingEngineRegistry engines,
        IProofingService proofing,
        INoteLanguageService noteLanguages,
        ILoggerService logger)
    {
        _catalog = catalog;
        _engines = engines;
        _proofing = proofing;
        _noteLanguages = noteLanguages;
        _logger = logger;
    }

    public long MaxFileBytes => 30L * 1024 * 1024;

    public async Task<ProofingDictionaryImportResult> ImportAsync(
        IReadOnlyList<ProofingDictionaryUpload> files,
        CancellationToken ct)
    {
        if (_catalog.ImportedRoot is not { } root || Pair(files) is not { } pair)
            return Refused(ProofingDictionaryError.Unreadable);

        var (affix, words) = pair;
        if (!ProofingLanguageNames.TryParseId(Stem(affix), out var id)
            || !ProofingLanguageNames.TryParseId(Stem(words), out var wordsId)
            || !string.Equals(id, wordsId, StringComparison.Ordinal))
        {
            return Refused(ProofingDictionaryError.Unreadable);
        }

        if (_engines.Find(id) is { } known
            && _engines.EnginesFor(known).FirstOrDefault()?.SourceOf(known) is not ProofingLanguageSource.Imported)
        {
            return Refused(ProofingDictionaryError.Exists);
        }

        var replaced = false;
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var staged = Path.Combine(root, ProofingDictionaryCatalog.StagingFolderName, Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staged);
            try
            {
                var affixPath = Path.Combine(staged, id + AffixExtension);
                var wordsPath = Path.Combine(staged, id + WordsExtension);
                if (!await CopyCappedAsync(affix.Content, affixPath, ct).ConfigureAwait(false)
                    || !await CopyCappedAsync(words.Content, wordsPath, ct).ConfigureAwait(false))
                {
                    return Refused(ProofingDictionaryError.TooLarge);
                }

                if (!await CanLoadAsync(id, wordsPath, affixPath).ConfigureAwait(false))
                    return Refused(ProofingDictionaryError.Unreadable);

                if (!Replace(root, id, staged))
                    return Refused(ProofingDictionaryError.Busy);

                replaced = true;
            }
            finally
            {
                TryDelete(staged);
            }
        }
        finally
        {
            // Dropped after the reload, and only for a dictionary that changed, so a refused import
            // leaves the loaded copy alone.
            _catalog.Reload();
            if (replaced)
                Evict(id);
            _gate.Release();
        }

        await _proofing.AppendLanguageAsync(id, ct).ConfigureAwait(false);
        return new ProofingDictionaryImportResult(_proofing.GetLanguage(id), null);
    }

    public async Task<ProofingDictionaryDeleteResult> DeleteAsync(string language, CancellationToken ct)
    {
        var removed = false;
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        var id = string.Empty;
        try
        {
            if (_catalog.Find(language) is not { Source: ProofingLanguageSource.Imported } entry
                || _catalog.ImportedRoot is not { } root)
            {
                return new ProofingDictionaryDeleteResult(false);
            }

            id = entry.Id;

            var gone = Path.Combine(root, ProofingDictionaryCatalog.StagingFolderName, Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(gone)!);
                Directory.Move(Path.Combine(root, id), gone);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                _logger.Log(LogLevel.Warning, LogCategory, $"The imported dictionary for '{id}' could not be removed.", ex);
                return new ProofingDictionaryDeleteResult(true, ProofingDictionaryError.Busy);
            }

            TryDelete(gone);
            removed = true;
        }
        finally
        {
            _catalog.Reload();
            if (removed)
                Evict(id);
            _gate.Release();
        }

        await _proofing.RemoveLanguageAsync(id, ct).ConfigureAwait(false);
        await _noteLanguages.RemoveLanguageAsync(id, ct).ConfigureAwait(false);
        return new ProofingDictionaryDeleteResult(true);
    }

    private static ProofingDictionaryImportResult Refused(string error) => new(null, error);

    private static ProofingDictionaryUpload? WithExtension(IReadOnlyList<ProofingDictionaryUpload> files, string extension)
    {
        var matching = files.Where(f => string.Equals(Path.GetExtension(f.FileName), extension, StringComparison.OrdinalIgnoreCase)).ToArray();
        return matching.Length == 1 ? matching[0] : null;
    }

    private static (ProofingDictionaryUpload Affix, ProofingDictionaryUpload Words)? Pair(IReadOnlyList<ProofingDictionaryUpload> files) =>
        files.Count == 2 && WithExtension(files, AffixExtension) is { } affix && WithExtension(files, WordsExtension) is { } words
            ? (affix, words)
            : null;

    private static string Stem(ProofingDictionaryUpload file) =>
        Path.GetFileNameWithoutExtension(Path.GetFileName(file.FileName));

    private async Task<bool> CopyCappedAsync(Stream source, string path, CancellationToken ct)
    {
        await using var target = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        var buffer = new byte[81920];
        long total = 0;
        int read;
        while ((read = await source.ReadAsync(buffer, ct).ConfigureAwait(false)) > 0)
        {
            total += read;
            if (total > MaxFileBytes)
                return false;

            await target.WriteAsync(buffer.AsMemory(0, read), ct).ConfigureAwait(false);
        }

        return true;
    }

    private async Task<bool> CanLoadAsync(string id, string wordsPath, string affixPath)
    {
        try
        {
            var loaded = await Task.Run(() => WordList.CreateFromFiles(wordsPath, affixPath)).ConfigureAwait(false);
            return loaded.RootWords.Any();
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.Log(LogLevel.Warning, LogCategory, $"An imported dictionary for '{id}' could not be loaded.", ex);
            return false;
        }
    }

    // Moves the old folder aside before the new one moves in. Returns false when a move is refused,
    // with the old folder back in place, so a failed replace never loses the original.
    private bool Replace(string root, string id, string staged)
    {
        var target = Path.Combine(root, id);
        string? aside = null;
        try
        {
            if (Directory.Exists(target))
            {
                aside = Path.Combine(root, ProofingDictionaryCatalog.StagingFolderName, Guid.NewGuid().ToString("N") + "-old");
                Directory.Move(target, aside);
            }

            Directory.Move(staged, target);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Log(LogLevel.Warning, LogCategory, $"The imported dictionary for '{id}' could not be moved into place.", ex);
            RestoreOriginal(target, aside);
            return false;
        }

        if (aside is not null)
            TryDelete(aside);

        return true;
    }

    private void RestoreOriginal(string target, string? aside)
    {
        if (aside is null || !Directory.Exists(aside) || Directory.Exists(target))
            return;

        try
        {
            Directory.Move(aside, target);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Log(LogLevel.Error, LogCategory, $"The previous dictionary could not be put back from '{aside}'.", ex);
        }
    }

    private void Evict(string id)
    {
        foreach (var engine in _engines.Engines)
            engine.Evict(id);
    }

    private void TryDelete(string folder)
    {
        try
        {
            if (Directory.Exists(folder))
                Directory.Delete(folder, recursive: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.Log(LogLevel.Warning, LogCategory, $"The folder '{folder}' could not be removed.", ex);
        }
    }
}
