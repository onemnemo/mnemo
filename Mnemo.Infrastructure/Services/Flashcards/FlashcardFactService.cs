using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Flashcards.Generation;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <inheritdoc />
public sealed class FlashcardFactService : IFlashcardFactService
{
    private readonly IFlashcardStore _store;
    private readonly IFactRepository _facts;
    private readonly ICardTypeRepository _types;
    private readonly ICardRepository _cards;
    private readonly FlashcardCardMaterializer _materializer;
    private readonly FlashcardClock _clock;
    private readonly ITrashService _trash;

    /// The sweep runs after the save commits so an interruption leaves the card live.
    public FlashcardFactService(
        IFlashcardStore store,
        IFactRepository facts,
        ICardTypeRepository types,
        ICardRepository cards,
        FlashcardCardMaterializer materializer,
        FlashcardClock clock,
        ITrashService trash)
    {
        _store = store;
        _facts = facts;
        _types = types;
        _cards = cards;
        _materializer = materializer;
        _clock = clock;
        _trash = trash;
    }

    public Task<IReadOnlyList<FlashcardCardType>> ListCardTypesAsync(CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _types.ListAsync(conn, ct), cancellationToken);

    public Task<FlashcardCardType?> GetCardTypeAsync(string typeId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _types.GetAsync(conn, typeId, ct), cancellationToken);

    public Task<int> CountFactsUsingTypeAsync(string typeId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _types.CountFactsAsync(conn, typeId, ct), cancellationToken);

    public async Task<FlashcardCardType> SaveCardTypeAsync(FlashcardCardType type, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(type);
        var now = _clock.Now;
        var orphaned = new List<string>();

        var saved = await _store.WriteAsync(async (conn, tx, ct) =>
        {
            var previous = await _types.GetAsync(conn, type.Id, ct).ConfigureAwait(false);
            if (previous is not null && previous.IsBuiltIn && !type.IsBuiltIn)
                throw new ArgumentException("A built in card type cannot stop being one.", nameof(type));

            var saved = FlashcardCardTypeEdit.CarryRenames(previous, type) with
            {
                IsBuiltIn = previous?.IsBuiltIn ?? type.IsBuiltIn,
                CreatedAt = previous?.CreatedAt ?? now,
                UpdatedAt = now,
            };
            FlashcardCardTypeEdit.Validate(saved);
            await _types.UpsertAsync(conn, tx, saved, ct).ConfigureAwait(false);

            // A fact that would now make nothing keeps its cards rather than losing them.
            if (previous is not null)
            {
                foreach (var fact in await _facts.ListByTypeAsync(conn, saved.Id, ct).ConfigureAwait(false))
                {
                    var applied = await _materializer
                        .ApplyAsync(conn, tx, saved, fact, fact.DeckId, importedCards: null, now, generatedBefore: null, ct)
                        .ConfigureAwait(false);
                    if (applied.Orphaned is { Count: > 0 } lost)
                        orphaned.AddRange(lost);
                }
            }

            return saved;
        }, cancellationToken).ConfigureAwait(false);

        await SweepToTrashAsync(orphaned, cancellationToken).ConfigureAwait(false);
        return saved;
    }

    public async Task<FlashcardCardTypePreflight> PreviewCardTypeSaveAsync(
        FlashcardCardType type, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(type);

        return await _store.ReadAsync(async (conn, ct) =>
        {
            var stored = await _types.GetAsync(conn, type.Id, ct).ConfigureAwait(false);
            if (stored is null)
                return new FlashcardCardTypePreflight(0, 0);

            // Shaped like a save so the count matches the type that would be saved.
            var proposed = FlashcardCardTypeEdit.CarryRenames(stored, type) with
            {
                IsBuiltIn = stored.IsBuiltIn,
                Generator = stored.Generator,
                GenerateFrom = stored.GenerateFrom,
            };

            var cards = 0;
            var facts = 0;
            foreach (var fact in await _facts.ListByTypeAsync(conn, stored.Id, ct).ConfigureAwait(false))
            {
                var lost = await CountLostCardsAsync(conn, proposed, fact, ct).ConfigureAwait(false);
                if (lost == 0)
                    continue;
                cards += lost;
                facts++;
            }

            return new FlashcardCardTypePreflight(cards, facts);
        }, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Counted over owned cards because only they see a layout that has already gone.</summary>
    private async Task<int> CountLostCardsAsync(
        SqliteConnection conn, FlashcardCardType proposed, FlashcardFact fact, CancellationToken ct)
    {
        var generated = FlashcardGeneration.Generate(proposed, fact);

        if (generated.Count == 0)
            return 0;

        var keys = new HashSet<string>(generated.Select(card => card.Key), StringComparer.Ordinal);
        var owned = await _facts.GetCardKeysAsync(conn, fact.Id, ct).ConfigureAwait(false);
        return owned.Count(key => !key.IsHeld && !keys.Contains(key.LayoutKey));
    }

    public Task<bool> DeleteCardTypeAsync(string typeId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            var used = await _types.CountFactsAsync(conn, typeId, ct).ConfigureAwait(false);
            if (used > 0)
                throw new InvalidOperationException($"This card type still holds {used} pieces of material.");

            // Trashed material keeps its type id so the type stays until those are removed.
            var held = await _types.CountAllFactsAsync(conn, typeId, ct).ConfigureAwait(false);
            if (held > 0)
                throw new InvalidOperationException($"This card type still holds {held} pieces of material in the trash.");

            return await _types.DeleteAsync(conn, tx, typeId, ct).ConfigureAwait(false);
        }, cancellationToken);

    public Task<FlashcardFact?> GetFactAsync(string factId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _facts.GetAsync(conn, factId, ct), cancellationToken);

    public Task<FlashcardFact?> GetFactForCardAsync(string cardId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync((conn, ct) => _facts.GetByCardAsync(conn, cardId, ct), cancellationToken);

    public Task<IReadOnlyDictionary<string, string>> GetSyncConflictsAsync(string factId, CancellationToken cancellationToken = default) =>
        _store.ReadAsync<IReadOnlyDictionary<string, string>>(async (conn, ct) =>
        {
            var found = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (field, mark) in Conflicts(await ReadExtraAsync(conn, null, factId, ct).ConfigureAwait(false)) ?? [])
            {
                if (mark is JsonValue value && value.TryGetValue<string>(out var text))
                    found[field] = text;
            }
            return found;
        }, cancellationToken);

    public Task<bool> ClearSyncConflictAsync(string factId, string fieldId, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            var extra = await ReadExtraAsync(conn, tx, factId, ct).ConfigureAwait(false);
            if (extra is null || Conflicts(extra) is not { } conflicts || !conflicts.Remove(fieldId))
                return false;
            return await WriteConflictsAsync(conn, tx, factId, extra, conflicts, ct).ConfigureAwait(false);
        }, cancellationToken);

    // A save settles a mark when it changes the field, or when the field now holds the other text.
    private static async Task SettleSyncConflictsAsync(
        SqliteConnection conn, SqliteTransaction tx, FlashcardFact before, FlashcardFact after, CancellationToken ct)
    {
        var extra = await ReadExtraAsync(conn, tx, after.Id, ct).ConfigureAwait(false);
        if (extra is null || Conflicts(extra) is not { } conflicts)
            return;
        var settled = conflicts
            .Where(c => after.Value(c.Key) != before.Value(c.Key)
                || (c.Value is JsonValue mark && mark.TryGetValue<string>(out var text) && after.Value(c.Key) == text))
            .Select(c => c.Key)
            .ToList();
        if (settled.Count == 0)
            return;
        foreach (var field in settled)
            conflicts.Remove(field);
        await WriteConflictsAsync(conn, tx, after.Id, extra, conflicts, ct).ConfigureAwait(false);
    }

    private static async Task<bool> WriteConflictsAsync(
        SqliteConnection conn, SqliteTransaction tx, string factId, JsonObject extra, JsonObject conflicts, CancellationToken ct)
    {
        if (conflicts.Count == 0)
            extra.Remove(FlashcardFact.SyncConflictsKey);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "UPDATE FlashcardFacts SET ExtraJson = $extra WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", factId);
        cmd.Parameters.AddWithValue("$extra", extra.Count == 0 ? DBNull.Value : extra.ToJsonString());
        return await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false) > 0;
    }

    // Sync keeps the marks in the fact's extra data, which no other part of the app reads or writes.
    private static async Task<JsonObject?> ReadExtraAsync(SqliteConnection conn, SqliteTransaction? tx, string factId, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT ExtraJson FROM FlashcardFacts WHERE Id = $id AND TrashId IS NULL;";
        cmd.Parameters.AddWithValue("$id", factId);
        if (await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not string text)
            return null;
        try
        {
            return JsonNode.Parse(text) as JsonObject;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static JsonObject? Conflicts(JsonObject? extra) =>
        extra?[FlashcardFact.SyncConflictsKey] as JsonObject;

    public async Task<FlashcardFactSaved> SaveFactAsync(FlashcardFactDraft draft, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(draft);
        var saved = await SaveFactsAsync([draft], cancellationToken).ConfigureAwait(false);
        return saved[0];
    }

    public async Task<IReadOnlyList<FlashcardFactSaved>> SaveFactsAsync(
        IReadOnlyList<FlashcardFactDraft> drafts, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(drafts);
        if (drafts.Count == 0)
            return [];

        var now = _clock.Now;
        var orphaned = new List<string>();
        var restored = new List<string>();

        var written = await _store.WriteAsync(async (conn, tx, ct) =>
        {
            // Types are cached per save because a package imports thousands of notes under few types.
            var types = new Dictionary<string, FlashcardCardType>(StringComparer.Ordinal);
            var saved = new List<FlashcardFactSaved>(drafts.Count);
            foreach (var draft in drafts)
                saved.Add(await SaveOneAsync(conn, tx, draft, types, orphaned, restored, now, ct).ConfigureAwait(false));

            // The row goes with the save because a restored card is the only holder of its trash entry.
            foreach (var entryId in restored)
            {
                await using var cmd = conn.CreateCommand();
                cmd.Transaction = tx;
                cmd.CommandText = "DELETE FROM TrashEntries WHERE Id = $id AND Kind = $kind;";
                cmd.Parameters.AddWithValue("$id", entryId);
                cmd.Parameters.AddWithValue("$kind", FlashcardCardTrashSource.TrashKind);
                await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            return (IReadOnlyList<FlashcardFactSaved>)saved;
        }, cancellationToken).ConfigureAwait(false);

        await SweepToTrashAsync(orphaned, cancellationToken).ConfigureAwait(false);
        return written;
    }

    private async Task<FlashcardFactSaved> SaveOneAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        FlashcardFactDraft draft,
        Dictionary<string, FlashcardCardType> types,
        List<string> orphaned,
        List<string> restored,
        DateTimeOffset now,
        CancellationToken ct)
    {
        if (!types.TryGetValue(draft.TypeId, out var type))
        {
            type = await _types.GetAsync(conn, draft.TypeId, ct).ConfigureAwait(false)
                ?? throw new ArgumentException($"There is no card type '{draft.TypeId}'.", nameof(draft));
            types[draft.TypeId] = type;
        }

        var existing = draft.Id is null
            ? null
            : await _facts.GetAsync(conn, draft.Id, ct).ConfigureAwait(false);

        // A retype drops the image and masks. Swept cards cannot be restored from a snapshot.
        if (existing is not null && !string.Equals(existing.TypeId, draft.TypeId, StringComparison.Ordinal))
        {
            var previous = types.GetValueOrDefault(existing.TypeId)
                ?? await _types.GetAsync(conn, existing.TypeId, ct).ConfigureAwait(false);
            if (previous is not null && IsOcclusion(previous))
                throw new ArgumentException("Image occlusion material keeps its type.", nameof(draft));
        }

        var fact = new FlashcardFact(
            Id: existing?.Id ?? Guid.NewGuid().ToString("N"),
            DeckId: draft.DeckId,
            TypeId: draft.TypeId,
            Values: IsOcclusion(type) ? WithCanonicalMasks(draft.Values) : draft.Values,
            Media: draft.Media,
            Tags: draft.Tags,
            IsFlagged: existing?.IsFlagged ?? false,
            SourceInfo: existing?.SourceInfo,
            CreatedAt: existing?.CreatedAt ?? now,
            UpdatedAt: now);

        if (!FlashcardCardMaterializer.WouldMakeCards(type, fact))
            throw new ArgumentException("This would make no cards. Fill in a field a card uses.", nameof(draft));

        var generatedBefore = existing is null
            ? null
            : await GeneratedKeysAsync(conn, existing, types, ct).ConfigureAwait(false);

        await _facts.UpsertAsync(conn, tx, fact, ct).ConfigureAwait(false);
        if (existing is not null)
            await SettleSyncConflictsAsync(conn, tx, existing, fact, ct).ConfigureAwait(false);
        var result = await _materializer
            .ApplyAsync(conn, tx, type, fact, existing?.DeckId, draft.Cards, now, generatedBefore, ct)
            .ConfigureAwait(false);

        // Lost cards stay live rows until the sweep so they are left out here.
        var lost = result.Orphaned is { Count: > 0 } ? new HashSet<string>(result.Orphaned, StringComparer.Ordinal) : null;
        if (lost is not null)
        {
            orphaned.AddRange(result.Orphaned);
            if (existing is not null && string.Equals(type.Generator, FlashcardGenerators.Occlusion, StringComparison.Ordinal))
                await FlashcardOcclusionSnapshots.KeepAsync(conn, tx, existing, result.Orphaned, ct).ConfigureAwait(false);
        }
        if (result.Restored is { Count: > 0 })
            restored.AddRange(result.Restored);

        var keys = await _facts.GetCardKeysAsync(conn, fact.Id, ct).ConfigureAwait(false);
        var cards = new List<Flashcard>(keys.Count);
        foreach (var key in keys)
        {
            if (lost is not null && lost.Contains(key.CardId))
                continue;
            if (await _cards.GetAsync(conn, key.CardId, ct).ConfigureAwait(false) is { } card)
                cards.Add(card);
        }

        await AssetCleanupQueue
            .EnqueueAsync(conn, tx, FlashcardAssetReferences.AssetOwner, DroppedMediaPaths(existing, fact), now, ct)
            .ConfigureAwait(false);

        return new FlashcardFactSaved(fact, cards, result.Added, result.Removed);
    }

    /// <summary>Layouts as stored, under the type the fact was stored with.</summary>
    private async Task<IReadOnlySet<string>?> GeneratedKeysAsync(
        SqliteConnection conn, FlashcardFact fact, Dictionary<string, FlashcardCardType> types, CancellationToken ct)
    {
        if (!types.TryGetValue(fact.TypeId, out var type))
        {
            if (await _types.GetAsync(conn, fact.TypeId, ct).ConfigureAwait(false) is not { } stored)
                return null;
            types[fact.TypeId] = type = stored;
        }

        return FlashcardGeneration.Generate(type, fact).Select(card => card.Key).ToHashSet(StringComparer.Ordinal);
    }

    /// <summary>Cards share the material's files and cascade away with it.</summary>
    public Task DeleteFactsAsync(IReadOnlyList<string> factIds, CancellationToken cancellationToken = default) =>
        _store.WriteAsync(async (conn, tx, ct) =>
        {
            var files = new List<string>();
            foreach (var id in factIds)
            {
                var fact = await _facts.GetAsync(conn, id, ct).ConfigureAwait(false);
                if (fact is not null)
                    files.AddRange(fact.Media.Values.SelectMany(list => list).Select(a => a.FilePath));
            }

            // Held cards are detached first so they can still be restored as freeform cards.
            await FlashcardTrashCascade.DetachHeldCardsAsync(conn, tx, factIds, ct).ConfigureAwait(false);

            await _facts.DeleteManyAsync(conn, tx, factIds, ct).ConfigureAwait(false);
            await AssetCleanupQueue
                .EnqueueAsync(conn, tx, FlashcardAssetReferences.AssetOwner, files, _clock.Now, ct)
                .ConfigureAwait(false);
        }, cancellationToken);

    /// <summary>Cards go to the trash rather than being destroyed so an edit never loses reviews.</summary>
    private async Task SweepToTrashAsync(IReadOnlyList<string> cardIds, CancellationToken cancellationToken)
    {
        if (cardIds.Count == 0)
            return;

        var requests = new List<TrashDeleteRequest>(cardIds.Count);
        foreach (var cardId in cardIds)
            requests.Add(new TrashDeleteRequest(FlashcardCardTrashSource.TrashKind, cardId));

        // The capture marks swept cards so the person's own deletes stay separate.
        await FlashcardCardTrashSource
            .SweepAsync(() => _trash.DeleteAsync(requests, cancellationToken))
            .ConfigureAwait(false);
    }

    private static bool IsOcclusion(FlashcardCardType type) =>
        string.Equals(type.Generator, FlashcardGenerators.Occlusion, StringComparison.Ordinal);

    /// <summary>A mask that cannot be read is refused rather than dropped because the next save would lose it.</summary>
    private static IReadOnlyDictionary<string, string> WithCanonicalMasks(IReadOnlyDictionary<string, string> values)
    {
        if (!values.TryGetValue(FlashcardCardType.OcclusionMasksFieldId, out var raw) || string.IsNullOrWhiteSpace(raw))
            return values;

        var parsed = FlashcardOcclusion.Parse(raw);
        if (parsed.Masks.Count < FlashcardOcclusion.CountWritten(raw))
        {
            throw new ArgumentException(
                $"Some masks could not be read, or there are more than {FlashcardOcclusion.MaxMasks}. Nothing was saved.",
                nameof(values));
        }

        return new Dictionary<string, string>(values, StringComparer.Ordinal)
        {
            [FlashcardCardType.OcclusionMasksFieldId] = FlashcardOcclusion.Serialize(parsed),
        };
    }

    /// <summary>Files are kept until the save commits so a failed save loses no picture.</summary>
    private static IReadOnlyList<string> DroppedMediaPaths(FlashcardFact? before, FlashcardFact after)
    {
        if (before is null)
            return Array.Empty<string>();

        var kept = after.Media.Values.SelectMany(list => list).Select(a => a.Id).ToHashSet(StringComparer.Ordinal);
        return before.Media.Values.SelectMany(list => list)
            .Where(a => !kept.Contains(a.Id))
            .Select(a => a.FilePath)
            .ToArray();
    }
}
