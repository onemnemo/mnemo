using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <remarks>A package from a newer build is refused rather than read partially.</remarks>
public sealed class FlashcardsMnemoPayloadHandler : IMnemoPayloadHandler, IMnemoPayloadInspector
{
    private const string AssetPrefix = "assets/images/";

    private const int PayloadSchemaVersion = 3;

    private readonly IFlashcardLibraryService _library;
    private readonly IFlashcardCardService _cards;
    private readonly IFlashcardPresetService _presetService;
    private readonly IFlashcardStore _store;
    private readonly IFolderRepository _folders;
    private readonly IDeckRepository _decks;
    private readonly ICardRepository _cardRows;
    private readonly IFactRepository _facts;
    private readonly ICardTypeRepository _cardTypes;
    private readonly IPresetRepository _presets;
    private readonly IScheduleRepository _schedules;
    private readonly IReviewRepository _reviews;
    private readonly IDailyStatsRepository _dailyStats;
    private readonly ILoggerService _logger;
    private readonly string? _imagesDirectory;
    private readonly SharedImageStore _images;

    public FlashcardsMnemoPayloadHandler(
        IFlashcardLibraryService library,
        IFlashcardCardService cards,
        IFlashcardPresetService presetService,
        IFlashcardStore store,
        IFolderRepository folders,
        IDeckRepository decks,
        ICardRepository cardRows,
        IFactRepository facts,
        ICardTypeRepository cardTypes,
        IPresetRepository presets,
        IScheduleRepository schedules,
        IReviewRepository reviews,
        IDailyStatsRepository dailyStats,
        ILoggerService logger,
        SharedImageStore images,
        string? imagesDirectory = null)
    {
        _library = library;
        _cards = cards;
        _presetService = presetService;
        _store = store;
        _folders = folders;
        _decks = decks;
        _cardRows = cardRows;
        _facts = facts;
        _cardTypes = cardTypes;
        _presets = presets;
        _schedules = schedules;
        _reviews = reviews;
        _dailyStats = dailyStats;
        _logger = logger;
        _images = images;
        _imagesDirectory = imagesDirectory;
    }

    private string ImagesDirectory => _imagesDirectory ?? MnemoAppPaths.GetImagesDirectory();

    public string PayloadType => "flashcards";

    public async Task<MnemoPayloadExportData> ExportAsync(MnemoPayloadExportContext context, CancellationToken cancellationToken = default)
    {
        var capture = new FlashcardCollectionCapture(
            _library, _cards, _store, _presets, _cardTypes, _facts, _reviews, _dailyStats);
        var captured = await capture.CaptureAsync(context.Options, cancellationToken).ConfigureAwait(false);

        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
        {
            [FlashcardPayloadDatabase.FileName] = FlashcardPayloadDatabase.Write(captured.Snapshot),
        };
        AddImageAssets(files, captured.AttachmentPaths);

        return new MnemoPayloadExportData
        {
            ItemCount = captured.Snapshot.Decks.Count,
            SchemaVersion = PayloadSchemaVersion,
            Files = files,
        };
    }

    public async Task<MnemoPayloadImportResult> ImportAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        if (RefusalFor(context.Entry) is { } refusal)
            return refusal;

        if (!context.Files.TryGetValue(FlashcardPayloadDatabase.FileName, out var bytes))
            return new MnemoPayloadImportResult { Warnings = { TransferWarning.Of("FlashcardsPayloadMissingFile") } };

        if (ReadSnapshot(bytes) is not { } snapshot)
            return new MnemoPayloadImportResult { Warnings = { TransferWarning.Of("FlashcardsPayloadUnreadable") } };

        var imagesDirectory = ImagesDirectory;
        var sharedDirectory = _images.Directory;
        await RestoreImageAssetsAsync(context.Files, imagesDirectory, cancellationToken).ConfigureAwait(false);

        string FilePath(string fileName)
        {
            var shared = Path.Combine(sharedDirectory, fileName);
            return File.Exists(shared) ? shared : Path.Combine(imagesDirectory, fileName);
        }

        var restore = new FlashcardCollectionRestore(
            _store, _presetService, _folders, _decks, _cardRows, _facts, _cardTypes,
            _presets, _schedules, _reviews, _dailyStats, _logger, FilePath);
        var targetFolderId = ImportExportOptionKeys.GetStringOption(context.Options.PayloadOptions, MnemoPayloadOptionKeys.DeckTargetFolderId);
        return await restore.RestoreAsync(snapshot, context.Options.ConflictPolicy, cancellationToken, targetFolderId).ConfigureAwait(false);
    }

    public async Task<MnemoPayloadEvidence> InspectAsync(MnemoPayloadImportContext context, CancellationToken cancellationToken = default)
    {
        var evidence = new MnemoPayloadEvidence
        {
            PayloadType = PayloadType,
            PayloadVersion = context.Entry.SchemaVersion,
            SupportedPayloadVersion = PayloadSchemaVersion,
            CanRead = context.Entry.SchemaVersion <= PayloadSchemaVersion,
        };

        if (!evidence.CanRead
            || !context.Files.TryGetValue(FlashcardPayloadDatabase.FileName, out var bytes)
            || ReadSnapshot(bytes) is not { } snapshot)
        {
            return evidence;
        }

        var packagedDeckIds = new HashSet<string>(snapshot.Decks.Select(d => d.Id), StringComparer.Ordinal);
        var packagedCardIds = new HashSet<string>(
            snapshot.Decks.SelectMany(d => d.Cards ?? new List<CardSnapshotDto>()).Select(c => c.Id),
            StringComparer.Ordinal);

        evidence.InPackage = snapshot.Decks.Count;

        await _store.ReadAsync(async (conn, ct) =>
        {
            var localDecks = await _decks.ListHeadersAsync(conn, ct).ConfigureAwait(false);
            foreach (var deck in localDecks)
            {
                if (!packagedDeckIds.Contains(deck.Id))
                {
                    evidence.MissingFromPackage++;
                    continue;
                }

                evidence.AlreadyHere++;

                // Only cards in a deck the package also holds count as lost to a replace.
                // Other cards either come back or are never touched.
                foreach (var card in await _cardRows.ListByDeckAsync(conn, deck.Id, ct).ConfigureAwait(false))
                {
                    if (!packagedCardIds.Contains(card.Id))
                        evidence.ReplaceWouldDiscard++;
                }
            }

            return true;
        }, cancellationToken).ConfigureAwait(false);

        evidence.NewHere = evidence.InPackage - evidence.AlreadyHere;
        return evidence;
    }

    /// <remarks>
    /// Reading a newer format as this one would quietly drop whatever does not line up. Refusing leaves the package intact for a build that understands it.
    /// </remarks>
    private MnemoPayloadImportResult? RefusalFor(MnemoPackageEntry entry)
    {
        if (entry.SchemaVersion <= PayloadSchemaVersion)
            return null;

        var version = entry.SchemaVersion;
        _logger.Warning("Flashcards", $"Refused a flashcards payload in format {version}; this build reads up to {PayloadSchemaVersion}.");
        return new MnemoPayloadImportResult
        {
            Warnings = { TransferWarning.Of(
                "FlashcardsPackageTooNew",
                ("packageVersion", version.ToString(CultureInfo.InvariantCulture)),
                ("supportedVersion", PayloadSchemaVersion.ToString(CultureInfo.InvariantCulture))) },
        };
    }

    /// A truncated or foreign database skips the flashcards rather than failing the whole package.
    private FlashcardPayloadSnapshot? ReadSnapshot(byte[] bytes)
    {
        try
        {
            return FlashcardPayloadDatabase.Read(bytes);
        }
        catch (Exception ex) when (ex is SqliteException or System.Text.Json.JsonException or InvalidDataException or IOException)
        {
            _logger.Warning("Flashcards", $"Flashcards payload could not be read: {ex.Message}");
            return null;
        }
    }

    /// <summary>Every file travels under one prefix so older builds still restore it.</summary>
    private void AddImageAssets(IDictionary<string, byte[]> files, IReadOnlyList<string> attachmentPaths)
    {
        foreach (var path in attachmentPaths)
        {
            var fileName = Path.GetFileName(path);
            if (string.IsNullOrWhiteSpace(fileName))
                continue;

            var key = AssetPrefix + fileName;
            if (files.ContainsKey(key))
                continue;

            if (!File.Exists(path))
            {
                // A picture the user already deleted must never fail the export.
                _logger.Warning("Flashcards", $"Skipping missing card image '{path}' while exporting.");
                continue;
            }

            files[key] = File.ReadAllBytes(path);
        }
    }

    /// <summary>A restore never overwrites a picture this machine's cards already point at.</summary>
    private async Task RestoreImageAssetsAsync(IReadOnlyDictionary<string, byte[]> files, string imagesDirectory, CancellationToken cancellationToken)
    {
        var created = false;
        foreach (var pair in files)
        {
            if (!pair.Key.StartsWith(AssetPrefix, StringComparison.OrdinalIgnoreCase))
                continue;

            var fileName = Path.GetFileName(pair.Key.Replace('\\', '/'));
            if (string.IsNullOrWhiteSpace(fileName))
                continue;

            if (await _images.RestoreAsync(fileName, pair.Value, cancellationToken).ConfigureAwait(false))
                continue;

            if (!created)
            {
                Directory.CreateDirectory(imagesDirectory);
                created = true;
            }

            var destination = Path.Combine(imagesDirectory, fileName);
            if (File.Exists(destination))
                continue;

            File.WriteAllBytes(destination, pair.Value);
        }
    }
}
