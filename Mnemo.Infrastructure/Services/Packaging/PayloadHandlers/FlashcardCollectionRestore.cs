using Mnemo.Core.Enums;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Optimizer;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;

/// <summary>Keeps the package's ids so a restore returns the user to the same place. A row the trash holds is never written over.</summary>
internal sealed class FlashcardCollectionRestore
{
    private readonly IFlashcardStore _store;
    private readonly IFlashcardPresetService _presetService;
    private readonly IFolderRepository _folders;
    private readonly IDeckRepository _decks;
    private readonly ICardRepository _cards;
    private readonly IFactRepository _facts;
    private readonly ICardTypeRepository _cardTypes;
    private readonly IPresetRepository _presets;
    private readonly IScheduleRepository _schedules;
    private readonly IReviewRepository _reviews;
    private readonly IDailyStatsRepository _dailyStats;
    private readonly ILoggerService _logger;
    private readonly Func<string, string> _filePath;

    public FlashcardCollectionRestore(
        IFlashcardStore store,
        IFlashcardPresetService presetService,
        IFolderRepository folders,
        IDeckRepository decks,
        ICardRepository cards,
        IFactRepository facts,
        ICardTypeRepository cardTypes,
        IPresetRepository presets,
        IScheduleRepository schedules,
        IReviewRepository reviews,
        IDailyStatsRepository dailyStats,
        ILoggerService logger,
        Func<string, string> filePath)
    {
        _store = store;
        _presetService = presetService;
        _folders = folders;
        _decks = decks;
        _cards = cards;
        _facts = facts;
        _cardTypes = cardTypes;
        _presets = presets;
        _schedules = schedules;
        _reviews = reviews;
        _dailyStats = dailyStats;
        _logger = logger;
        _filePath = filePath;
    }

    /// <summary>A live targetFolderId takes the top-level folders and loose decks. Nothing already there moves.</summary>
    public async Task<MnemoPayloadImportResult> RestoreAsync(
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        CancellationToken cancellationToken,
        string? targetFolderId = null)
    {
        // The fallback profile must exist before any deck names it because the deck table enforces the reference.
        await _presetService.GetOrCreateStandardAsync(cancellationToken).ConfigureAwait(false);

        var result = new MnemoPayloadImportResult();
        var filePath = _filePath;
        var now = DateTimeOffset.UtcNow;

        IReadOnlyDictionary<string, string> decksStored = new Dictionary<string, string>();
        IReadOnlyDictionary<string, string> cardsStored = new Dictionary<string, string>();
        await _store.WriteAsync(async (conn, tx, ct) =>
        {
            await RestorePresetsAsync(conn, tx, snapshot, policy, ct).ConfigureAwait(false);
            await RestoreCardTypesAsync(conn, tx, snapshot, policy, ct).ConfigureAwait(false);
            var target = targetFolderId is not null && await IsLiveFolderAsync(conn, targetFolderId, ct).ConfigureAwait(false)
                ? targetFolderId
                : null;
            var folderMap = await RestoreFoldersAsync(conn, tx, snapshot, policy, target, result, now, ct).ConfigureAwait(false);
            var deckMap = await RestoreDecksAsync(conn, tx, snapshot, policy, target, folderMap, result, now, ct).ConfigureAwait(false);
            var factMap = await RestoreFactsAsync(conn, tx, snapshot, policy, deckMap, filePath, ct).ConfigureAwait(false);
            var cardMap = await RestoreCardsAsync(conn, tx, snapshot, policy, deckMap, factMap, filePath, now, ct).ConfigureAwait(false);
            await RestoreHistoryAsync(conn, tx, snapshot, deckMap, cardMap, ct).ConfigureAwait(false);
            decksStored = deckMap;
            cardsStored = cardMap;
        }, cancellationToken).ConfigureAwait(false);

        // Published only once the transaction has committed so no rename points at a rolled back row.
        foreach (var (from, to) in decksStored)
            result.Remap(MnemoIdKinds.FlashcardDecks, from, to);
        foreach (var (from, to) in cardsStored)
            result.Remap(MnemoIdKinds.FlashcardCards, from, to);

        return result;
    }

    // ---- Collection wide rows ---------------------------------------------------------------------

    /// <summary>A profile this collection already has is kept unless the import replaces it because presets are shared.</summary>
    private async Task RestorePresetsAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        CancellationToken cancellationToken)
    {
        foreach (var preset in snapshot.Presets)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(preset.Id))
                continue;

            var exists = await _presets.ExistsAsync(conn, preset.Id, cancellationToken).ConfigureAwait(false);
            if (exists && policy != ImportConflictPolicy.Replace)
                continue;

            var restored = ToPreset(preset);
            if (!FsrsWeightRules.TryValidate(restored.Weights, out var weightError))
            {
                // A package is a zip anyone can edit so its weights pass the same gate as any other.
                _logger.Warning("Flashcards",
                    $"Scheduling profile '{restored.Name}' ({restored.Id}) in the package carries an FSRS weight vector that was refused: {weightError} The published defaults are used instead.");
                restored = restored with { Weights = null };
            }

            await _presets.UpsertAsync(conn, tx, restored, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>Card types keep their ids, as presets do.</summary>
    private async Task RestoreCardTypesAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        CancellationToken cancellationToken)
    {
        foreach (var type in snapshot.CardTypes)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(type.Id))
                continue;

            var existing = await _cardTypes.GetAsync(conn, type.Id, cancellationToken).ConfigureAwait(false);
            if (existing is not null && policy != ImportConflictPolicy.Replace)
                continue;

            await _cardTypes.UpsertAsync(conn, tx, ToCardType(type), cancellationToken).ConfigureAwait(false);
        }
    }

    private async Task<Dictionary<string, string>> RestoreFoldersAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        string? target,
        MnemoPayloadImportResult result,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        if (snapshot.Folders.Count == 0)
            return new Dictionary<string, string>(StringComparer.Ordinal);

        var existing = await _folders.ListAsync(conn, cancellationToken).ConfigureAwait(false);
        var held = await LibraryFolderSql.HeldFolderIdsAsync(conn, tx, cancellationToken).ConfigureAwait(false);
        var plan = PackageFolderTree.PlanImport(
            snapshot.Folders,
            f => f.Id,
            f => f.ParentId,
            f => f.Name,
            [.. existing.Select(f => new LiveFolder(f.Id, f.ParentId, f.Name))],
            held.Keys.ToHashSet(StringComparer.Ordinal),
            target,
            policy,
            NewId);

        foreach (var row in plan.Rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            await _folders.UpsertAsync(
                conn, tx, new FlashcardFolder(row.FinalId, row.Source.Name, row.ParentId, row.Source.Order), now, cancellationToken)
                .ConfigureAwait(false);
        }

        return new Dictionary<string, string>(plan.IdMap, StringComparer.Ordinal);
    }

    private async Task<bool> IsLiveFolderAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        string folderId,
        CancellationToken cancellationToken)
    {
        var live = await _folders.ListAsync(conn, cancellationToken).ConfigureAwait(false);
        return live.Any(f => string.Equals(f.Id, folderId, StringComparison.Ordinal));
    }

    private async Task<Dictionary<string, string>> RestoreDecksAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        string? target,
        IReadOnlyDictionary<string, string> folderMap,
        MnemoPayloadImportResult result,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        var existing = await _decks.ListHeadersAsync(conn, cancellationToken).ConfigureAwait(false);
        var existingIds = new HashSet<string>(existing.Select(d => d.Id), StringComparer.Ordinal);
        var existingFolderOf = existing.ToDictionary(d => d.Id, d => d.FolderId, StringComparer.Ordinal);
        var packageFolderIds = new HashSet<string>(snapshot.Folders.Select(f => f.Id), StringComparer.Ordinal);
        var liveFolderIds = new HashSet<string>(
            (await _folders.ListAsync(conn, cancellationToken).ConfigureAwait(false)).Select(f => f.Id), StringComparer.Ordinal);
        var usedNames = new HashSet<string>(existing.Select(d => d.Name), StringComparer.OrdinalIgnoreCase);

        foreach (var deck in snapshot.Decks)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var deckId = deck.Id;
            var name = deck.Name;
            var keepsPlace = false;

            if (existingIds.Contains(deckId))
            {
                if (policy == ImportConflictPolicy.Skip)
                {
                    result.SkippedCount++;
                    continue;
                }

                if (policy == ImportConflictPolicy.KeepBoth)
                {
                    deckId = NewId();
                    name = ImportNaming.NextAvailableName(name, usedNames);
                    result.DuplicatedCount++;
                }
                else
                {
                    await ClearDeckAsync(conn, tx, deckId, now, cancellationToken).ConfigureAwait(false);
                    keepsPlace = target is not null;
                }
            }

            usedNames.Add(name);
            var folderId = deck.FolderId;
            var loose = string.IsNullOrWhiteSpace(folderId) || !packageFolderIds.Contains(folderId);
            if (keepsPlace)
                folderId = existingFolderOf.GetValueOrDefault(deckId);
            else if (loose && target is not null)
                folderId = target;
            else if (!string.IsNullOrWhiteSpace(folderId) && folderMap.TryGetValue(folderId, out var remappedFolder))
                folderId = remappedFolder;

            // The deck table refuses a missing folder so such a deck goes to the top level.
            if (folderId is not null && !liveFolderIds.Contains(folderId))
                folderId = null;

            var presetId = await ResolvePresetIdAsync(conn, deck.PresetId, cancellationToken).ConfigureAwait(false);
            var header = new FlashcardDeckHeader(
                Id: deckId,
                FolderId: folderId,
                PresetId: presetId,
                Name: name,
                Description: deck.Description,
                Tags: deck.Tags ?? Array.Empty<string>(),
                SortOrder: deck.SortOrder,
                LastStudied: deck.LastStudied,
                Icon: deck.Icon,
                CreatedAt: deck.CreatedAt ?? now,
                UpdatedAt: deck.UpdatedAt ?? now);
            await _decks.UpsertAsync(conn, tx, header, cancellationToken).ConfigureAwait(false);

            // A held deck keeps its id so the package's deck gets a fresh one.
            if (await _decks.GetHeaderAsync(conn, deckId, cancellationToken).ConfigureAwait(false) is null)
            {
                deckId = NewId();
                await _decks.UpsertAsync(conn, tx, header with { Id = deckId }, cancellationToken).ConfigureAwait(false);
            }

            existingIds.Add(deckId);
            map[deck.Id] = deckId;
            result.ImportedCount++;
        }

        return map;
    }

    /// <summary>Cards go first by id because only a delete trigger keeps the search index in step. Files are queued because a restore may write the same picture back.</summary>
    private async Task ClearDeckAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        string deckId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var droppedPaths = new HashSet<string>(FlashcardAssetPaths.Comparer);

        var cards = await _cards.ListByDeckAsync(conn, deckId, cancellationToken).ConfigureAwait(false);
        if (cards.Count > 0)
        {
            foreach (var card in cards)
            {
                foreach (var attachment in card.Attachments ?? Array.Empty<FlashcardAttachment>())
                    FlashcardAssetPaths.Add(droppedPaths, attachment.FilePath);
            }

            await _cards.DeleteManyAsync(conn, tx, cards.Select(c => c.Id).ToArray(), cancellationToken).ConfigureAwait(false);
        }

        var facts = await _facts.ListByDeckAsync(conn, deckId, cancellationToken).ConfigureAwait(false);
        var orphaned = new List<FlashcardFact>();
        foreach (var fact in facts)
        {
            var keys = await _facts.GetCardKeysAsync(conn, fact.Id, cancellationToken).ConfigureAwait(false);
            if (keys.Count == 0)
                orphaned.Add(fact);
        }

        if (orphaned.Count > 0)
        {
            foreach (var fact in orphaned)
            {
                foreach (var group in fact.Media.Values)
                {
                    foreach (var attachment in group)
                        FlashcardAssetPaths.Add(droppedPaths, attachment.FilePath);
                }
            }

            await _facts.DeleteManyAsync(conn, tx, orphaned.Select(f => f.Id).ToArray(), cancellationToken).ConfigureAwait(false);
        }

        await _reviews.DeleteForDeckAsync(conn, tx, deckId, cancellationToken).ConfigureAwait(false);
        _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);
        await _dailyStats.DeleteForDeckAsync(conn, tx, deckId, cancellationToken).ConfigureAwait(false);

        await AssetCleanupQueue.EnqueueAsync(
            conn,
            tx,
            FlashcardAssetReferences.AssetOwner,
            droppedPaths,
            now,
            cancellationToken).ConfigureAwait(false);
    }

    private async Task<string> ResolvePresetIdAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        string? presetId,
        CancellationToken cancellationToken)
    {
        if (!string.IsNullOrWhiteSpace(presetId)
            && await _presets.ExistsAsync(conn, presetId, cancellationToken).ConfigureAwait(false))
        {
            return presetId;
        }

        return FlashcardPreset.StandardPresetId;
    }

    // ---- Material and cards -------------------------------------------------------------------

    private async Task<Dictionary<string, string>> RestoreFactsAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        IReadOnlyDictionary<string, string> deckMap,
        Func<string, string> filePath,
        CancellationToken cancellationToken)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var fact in snapshot.Facts)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(fact.Id))
                continue;

            var homeDeckId = await ResolveFactHomeAsync(conn, fact, deckMap, cancellationToken).ConfigureAwait(false);
            if (homeDeckId is null)
                continue;

            var id = fact.Id;
            if (await _facts.GetAsync(conn, id, cancellationToken).ConfigureAwait(false) is not null)
            {
                if (policy == ImportConflictPolicy.Skip)
                {
                    map[fact.Id] = id;
                    continue;
                }

                if (policy == ImportConflictPolicy.KeepBoth)
                    id = NewId();
            }

            await _facts.UpsertAsync(conn, tx, ToFact(fact, id, homeDeckId, filePath), cancellationToken).ConfigureAwait(false);

            // A held fact keeps its id so the package's material gets a fresh one.
            if (await _facts.GetAsync(conn, id, cancellationToken).ConfigureAwait(false) is null)
            {
                id = NewId();
                await _facts.UpsertAsync(conn, tx, ToFact(fact, id, homeDeckId, filePath), cancellationToken).ConfigureAwait(false);
            }

            map[fact.Id] = id;
        }

        return map;
    }

    /// <summary>Uses its own deck when present and otherwise a deck its cards went into so it stays reachable.</summary>
    private async Task<string?> ResolveFactHomeAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        FactSnapshotDto fact,
        IReadOnlyDictionary<string, string> deckMap,
        CancellationToken cancellationToken)
    {
        if (deckMap.TryGetValue(fact.DeckId, out var mapped))
            return mapped;

        if (!string.IsNullOrWhiteSpace(fact.DeckId)
            && await _decks.GetHeaderAsync(conn, fact.DeckId, cancellationToken).ConfigureAwait(false) is not null)
        {
            return fact.DeckId;
        }

        return deckMap.Values.FirstOrDefault();
    }

    private async Task<Dictionary<string, string>> RestoreCardsAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        ImportConflictPolicy policy,
        IReadOnlyDictionary<string, string> deckMap,
        IReadOnlyDictionary<string, string> factMap,
        Func<string, string> filePath,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var deck in snapshot.Decks)
        {
            if (!deckMap.TryGetValue(deck.Id, out var targetDeckId))
                continue;

            foreach (var card in deck.Cards ?? new List<CardSnapshotDto>())
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (string.IsNullOrWhiteSpace(card.Id))
                    continue;

                var cardId = card.Id;
                if (await _cards.GetAsync(conn, cardId, cancellationToken).ConfigureAwait(false) is not null)
                {
                    if (policy == ImportConflictPolicy.Skip)
                        continue;
                    if (policy == ImportConflictPolicy.KeepBoth)
                        cardId = NewId();
                }

                // Material and layout travel together or the card sits outside the one card per layout index.
                string? factId = null;
                if (!string.IsNullOrWhiteSpace(card.FactId)
                    && !string.IsNullOrWhiteSpace(card.LayoutKey)
                    && factMap.TryGetValue(card.FactId, out var mappedFact))
                {
                    factId = mappedFact;
                }

                var restored = ToCard(card, cardId, targetDeckId, factId, filePath, now);
                await _cards.UpsertAsync(conn, tx, restored, cancellationToken).ConfigureAwait(false);

                // A held card keeps its id so the package's card gets a fresh one.
                if (await _cards.GetAsync(conn, cardId, cancellationToken).ConfigureAwait(false) is null)
                {
                    cardId = NewId();
                    await _cards.UpsertAsync(
                        conn, tx, restored with { Id = cardId }, cancellationToken).ConfigureAwait(false);
                }

                map[card.Id] = cardId;
                await _schedules.UpsertAsync(conn, tx, ToSchedule(card, cardId, now), cancellationToken).ConfigureAwait(false);
            }
        }

        return map;
    }

    // ---- History ------------------------------------------------------------------------------

    private async Task RestoreHistoryAsync(
        Microsoft.Data.Sqlite.SqliteConnection conn,
        Microsoft.Data.Sqlite.SqliteTransaction tx,
        FlashcardPayloadSnapshot snapshot,
        IReadOnlyDictionary<string, string> deckMap,
        IReadOnlyDictionary<string, string> cardMap,
        CancellationToken cancellationToken)
    {
        var lastReviewedAt = new Dictionary<string, DateTimeOffset>(StringComparer.Ordinal);
        foreach (var deck in snapshot.Decks)
        {
            foreach (var card in deck.Cards ?? new List<CardSnapshotDto>())
            {
                if (card.LastReviewedAt is { } at && !string.IsNullOrWhiteSpace(card.Id))
                    lastReviewedAt[card.Id] = at;
            }
        }

        // A row whose text does not hash to its id is dropped, and its reviews fall back to unknown.
        var usable = new HashSet<string>(StringComparer.Ordinal);
        foreach (var settings in snapshot.SchedulingSettings)
        {
            if (!FlashcardSchedulingParams.IsValid(settings.Id, settings.Json))
                continue;
            await _reviews.EnsureSettingsAsync(conn, tx, new FlashcardSchedulingSettings(settings.Id, settings.Json!), cancellationToken).ConfigureAwait(false);
            usable.Add(settings.Id);
        }

        // The card a package schedule names may have landed under a new id, which gives its
        // reviews new Uids, so the schedule is pointed at whichever Uid its newest review ended up with.
        var latest = new Dictionary<string, string>(StringComparer.Ordinal);
        var wrote = false;
        foreach (var review in snapshot.Reviews)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!deckMap.TryGetValue(review.DeckId, out var deckId))
                continue;

            // A review of a card the import skipped still belongs to the deck's history, so it keeps
            // the card id it was answered under rather than being dropped.
            var landed = cardMap.TryGetValue(review.CardId, out var mapped);
            var cardId = landed ? mapped! : review.CardId;
            var grade = (FlashcardReviewGrade)review.Grade;
            var origin = (FlashcardReviewOrigin)review.Origin;
            var uid = review.Uid is not null && string.Equals(cardId, review.CardId, StringComparison.Ordinal)
                ? review.Uid
                : ReviewUid.For(cardId, review.ReviewedAt, grade, origin);
            await _reviews.RestoreAsync(conn, tx, new FlashcardReviewLog(
                Id: review.Id,
                CardId: cardId,
                DeckId: deckId,
                SessionId: review.SessionId,
                Grade: grade,
                ReviewedAt: review.ReviewedAt,
                ElapsedDays: review.ElapsedDays,
                ScheduledDays: review.ScheduledDays,
                StabilityAfter: review.StabilityAfter,
                DifficultyAfter: review.DifficultyAfter,
                StateBefore: review.StateBefore is { } before ? (FlashcardFsrsState)before : null,
                StateAfter: (FlashcardFsrsState)review.StateAfter,
                Origin: origin,
                Uid: uid,
                ParamsId: review.ParamsId is { } named && usable.Contains(named) ? named : null,
                TzId: review.TzId is { Length: > 0 and <= FlashcardSchedulingParams.MaxZoneIdLength } zone ? zone : null,
                TzOffsetMinutes: review.TzOffsetMinutes is { } offset && Math.Abs(offset) <= FlashcardSchedulingParams.MaxOffsetMinutes ? offset : null,
                StepIndexAfter: review.StepIndexAfter,
                DueAfter: review.DueAfter), cancellationToken).ConfigureAwait(false);
            wrote = true;

            if (landed && lastReviewedAt.TryGetValue(review.CardId, out var last) && last == review.ReviewedAt)
                latest[cardId] = uid;
        }

        foreach (var row in FlashcardReviewEventRestore.Bounded(snapshot.ReviewEvents))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (FlashcardReviewEventRestore.TryConvert(row, deckMap, cardMap, usable) is { } reviewEvent)
            {
                await _reviews.RestoreEventAsync(conn, tx, reviewEvent, cancellationToken).ConfigureAwait(false);
                wrote = true;
            }
        }

        // History lands on many days at once, so the whole kind is read once.
        if (wrote)
            _store.HintAfterCommit(FlashcardSyncKinds.ReviewDay);

        foreach (var (cardId, uid) in latest)
            await _schedules.SetLastReviewUidAsync(conn, tx, cardId, uid, cancellationToken).ConfigureAwait(false);

        foreach (var stat in snapshot.DailyStats)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!deckMap.TryGetValue(stat.DeckId, out var deckId))
                continue;

            await _dailyStats.RestoreAsync(conn, tx,
                new FlashcardDailyStat(deckId, stat.Date, stat.NewIntroduced, stat.ReviewsDone), cancellationToken)
                .ConfigureAwait(false);
        }
    }

    // ---- Snapshot to row ----------------------------------------------------------------------

    private Flashcard ToCard(
        CardSnapshotDto card,
        string cardId,
        string deckId,
        string? factId,
        Func<string, string> filePath,
        DateTimeOffset now)
    {
        // Tokens are stripped by filename so foreign paths never display.
        var carriesAttachments = card.Attachments is { Count: > 0 };
        var front = card.Front;
        var back = card.Back;
        if (carriesAttachments)
        {
            front = FlashcardImageTokenConverter.StripTokensForFiles(
                front, PackagedNames(card.Attachments!, FlashcardAttachment.FrontSide));
            back = FlashcardImageTokenConverter.StripTokensForFiles(
                back, PackagedNames(card.Attachments!, FlashcardAttachment.BackSide));
        }

        // Without structured attachments legacy tokens are the source for conversion.
        var conversion = FlashcardImageTokenConverter.Convert(cardId, front, back);
        if (!carriesAttachments)
        {
            foreach (var warning in conversion.Warnings)
                _logger.Warning("Flashcards", warning.Message);
        }

        return new Flashcard(
            Id: cardId,
            DeckId: deckId,
            Type: (FlashcardType)card.Type,
            Front: conversion.CleanFront,
            Back: conversion.CleanBack,
            Tags: card.Tags ?? Array.Empty<string>(),
            State: card.State is { } state ? (FlashcardCardState)state : FlashcardCardState.Active,
            IsFlagged: card.IsFlagged ?? false,
            Attachments: carriesAttachments
                ? ToAttachments(card.Attachments!, filePath)
                : conversion.Attachments,
            SourceInfo: ToSource(card.SourceInfo),
            FrontBlocks: card.FrontBlocks,
            BackBlocks: card.BackBlocks,
            CreatedAt: card.CreatedAt ?? now,
            UpdatedAt: card.UpdatedAt ?? now,
            FactId: factId,
            LayoutKey: factId is null ? null : card.LayoutKey);
    }

    private static FlashcardSchedule ToSchedule(CardSnapshotDto card, string cardId, DateTimeOffset now) => new(
        CardId: cardId,
        DueDate: card.DueDate == default ? now : card.DueDate,
        Stability: card.Stability,
        Difficulty: card.Difficulty,
        Reps: card.ReviewCount ?? 0,
        Lapses: card.LapseCount ?? 0,
        FsrsState: (FlashcardFsrsState)(card.FsrsState ?? 0),
        LearningStepIndex: card.LearningStepIndex ?? 0,
        LastReviewedAt: card.LastReviewedAt,
        BuriedUntil: card.BuriedUntil,
        LastReviewUid: string.Equals(cardId, card.Id, StringComparison.Ordinal) ? card.LastReviewUid : null);

    private static FlashcardFact ToFact(FactSnapshotDto fact, string id, string deckId, Func<string, string> filePath)
    {
        var media = new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(StringComparer.Ordinal);
        foreach (var pair in fact.Media ?? new Dictionary<string, List<AttachmentSnapshotDto>>())
        {
            var attachments = ToAttachments(pair.Value, filePath);
            if (attachments.Count > 0)
                media[pair.Key] = attachments;
        }

        return new FlashcardFact(
            Id: id,
            DeckId: deckId,
            TypeId: string.IsNullOrWhiteSpace(fact.TypeId) ? FlashcardCardType.BasicId : fact.TypeId,
            Values: fact.Values is null
                ? new Dictionary<string, string>(StringComparer.Ordinal)
                : new Dictionary<string, string>(fact.Values, StringComparer.Ordinal),
            Media: media,
            Tags: fact.Tags ?? Array.Empty<string>(),
            IsFlagged: fact.IsFlagged,
            SourceInfo: ToSource(fact.SourceInfo),
            CreatedAt: fact.CreatedAt ?? default,
            UpdatedAt: fact.UpdatedAt ?? default);
    }

    private static FlashcardPreset ToPreset(PresetSnapshotDto preset) => new(
        Id: preset.Id,
        Name: preset.Name,
        NewPerDay: preset.NewPerDay,
        MaxReviewsPerDay: preset.MaxReviewsPerDay,
        Algorithm: (FlashcardSchedulingAlgorithm)preset.Algorithm,
        DesiredRetention: preset.DesiredRetention,
        LearningSteps: preset.LearningSteps ?? new[] { 1, 10 },
        RelearnSteps: preset.RelearnSteps ?? new[] { 10 },
        ShuffleOrder: preset.ShuffleOrder,
        BuryRelated: preset.BuryRelated,
        AutoReveal: (FlashcardAutoReveal)preset.AutoReveal,
        Weights: preset.Weights,
        CreatedAt: preset.CreatedAt ?? default,
        UpdatedAt: preset.UpdatedAt ?? default,
        NextDayStartsAtHour: preset.NextDayStartsAtHour,
        LeechThreshold: preset.LeechThreshold,
        LeechAction: (FlashcardLeechAction)preset.LeechAction);

    private static FlashcardCardType ToCardType(CardTypeSnapshotDto type) => new(
        Id: type.Id,
        Name: type.Name,
        IsBuiltIn: type.IsBuiltIn,
        Fields: (type.Fields ?? new List<FieldSnapshotDto>())
            .Select(f => new FlashcardField(f.Id, f.Name, f.Hint))
            .ToList(),
        SortFieldId: type.SortFieldId,
        Layouts: (type.Layouts ?? new List<LayoutSnapshotDto>())
            .Select(l => new FlashcardLayout(l.Id, l.Name, l.Front, l.Back, l.Requires))
            .ToList(),
        Generator: type.Generator,
        GenerateFrom: type.GenerateFrom,
        CreatedAt: type.CreatedAt ?? default,
        UpdatedAt: type.UpdatedAt ?? default);

    private static FlashcardSourceInfo? ToSource(SourceSnapshotDto? source) =>
        source is { SourceType: { } type, SourceId: { } id }
            ? new FlashcardSourceInfo(type, id, source.DisplayLabel)
            : null;

    private static IReadOnlySet<string> PackagedNames(IReadOnlyList<AttachmentSnapshotDto> snapshots, string side)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var snapshot in snapshots)
        {
            var snapshotSide = string.Equals(snapshot.Side, FlashcardAttachment.BackSide, StringComparison.OrdinalIgnoreCase)
                ? FlashcardAttachment.BackSide
                : FlashcardAttachment.FrontSide;
            if (!string.Equals(snapshotSide, side, StringComparison.Ordinal))
                continue;

            var fileName = Path.GetFileName(snapshot.FileName.Replace('\\', '/'));
            if (!string.IsNullOrWhiteSpace(fileName))
                names.Add(fileName);
        }

        return names;
    }

    private static IReadOnlyList<FlashcardAttachment> ToAttachments(
        IReadOnlyList<AttachmentSnapshotDto> snapshots,
        Func<string, string> filePath)
    {
        var attachments = new List<FlashcardAttachment>(snapshots.Count);
        foreach (var snapshot in snapshots)
        {
            var fileName = Path.GetFileName(snapshot.FileName.Replace('\\', '/'));
            if (string.IsNullOrWhiteSpace(fileName))
                continue;

            attachments.Add(new FlashcardAttachment(
                Id: string.IsNullOrWhiteSpace(snapshot.Id) ? NewId() : snapshot.Id,
                Side: string.Equals(snapshot.Side, FlashcardAttachment.BackSide, StringComparison.OrdinalIgnoreCase)
                    ? FlashcardAttachment.BackSide
                    : FlashcardAttachment.FrontSide,
                FilePath: filePath(fileName),
                DisplayName: string.IsNullOrWhiteSpace(snapshot.DisplayName) ? fileName : snapshot.DisplayName,
                SizeBytes: snapshot.SizeBytes,
                Caption: snapshot.Caption));
        }

        return attachments;
    }

    private static string NewId() => Guid.NewGuid().ToString("N");
}
