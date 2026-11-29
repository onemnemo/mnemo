using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;

namespace Mnemo.Infrastructure.Services.Flashcards.Generation;

/// <param name="Orphaned">Orphaned cards stay live until the caller trashes them after commit.</param>
/// <param name="Restored">The caller drops their ledger rows after commit.</param>
public readonly record struct FlashcardMaterializeResult(
    int Added, int Updated, IReadOnlyList<string> Orphaned, IReadOnlyList<string>? Restored = null)
{
    public int Removed => Orphaned?.Count ?? 0;
}

/// <summary>Nothing here deletes a card so a removed layout only names its card as orphaned.</summary>
public sealed class FlashcardCardMaterializer
{
    private readonly ICardRepository _cards;
    private readonly IScheduleRepository _schedules;
    private readonly IFactRepository _facts;

    public FlashcardCardMaterializer(ICardRepository cards, IScheduleRepository schedules, IFactRepository facts)
    {
        _cards = cards;
        _schedules = schedules;
        _facts = facts;
    }

    /// <summary>Callers check this first so nobody loses cards to a half finished edit.</summary>
    public static bool WouldMakeCards(FlashcardCardType type, FlashcardFact fact) =>
        FlashcardGeneration.Generate(type, fact).Count > 0;

    /// <param name="importedCards">Unlisted layouts start New.</param>
    /// <param name="generatedBefore">A held card returns only when its layout was not generated before this edit.</param>
    public async Task<FlashcardMaterializeResult> ApplyAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        FlashcardCardType type,
        FlashcardFact fact,
        string? previousDeckId,
        IReadOnlyDictionary<string, FlashcardImportedCard>? importedCards,
        DateTimeOffset now,
        IReadOnlySet<string>? generatedBefore,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(type);
        ArgumentNullException.ThrowIfNull(fact);

        var generated = FlashcardGeneration.Generate(type, fact);
        if (generated.Count == 0)
            return default;

        var owned = await _facts.GetCardKeysAsync(conn, fact.Id, cancellationToken).ConfigureAwait(false);
        var existing = owned.Where(k => !k.IsHeld)
            .ToDictionary(k => k.LayoutKey, k => k.CardId, StringComparer.Ordinal);

        // A held layout never gets a second card because the two would fight over one slot.
        var held = owned.Where(k => k.IsHeld)
            .GroupBy(k => k.LayoutKey, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.First().CardId, StringComparer.Ordinal);

        var cardType = CardTypeOf(type);

        // Moving the material moves every card it makes. That includes a card filed elsewhere.
        var factMoved = previousDeckId is not null
            && !string.Equals(previousDeckId, fact.DeckId, StringComparison.Ordinal);

        var added = 0;
        var updated = 0;
        var restored = new List<string>();
        foreach (var card in generated)
        {
            if (held.TryGetValue(card.Key, out var heldId))
            {
                if (generatedBefore is not null && !generatedBefore.Contains(card.Key)
                    && await TakeBackAsync(conn, tx, heldId, cancellationToken).ConfigureAwait(false) is { } entryId)
                {
                    await UpdateAsync(conn, tx, heldId, fact, card, cardType, factMoved, now, cancellationToken).ConfigureAwait(false);
                    restored.Add(entryId);
                    updated++;
                }

                continue;
            }

            if (existing.Remove(card.Key, out var cardId))
            {
                await UpdateAsync(conn, tx, cardId, fact, card, cardType, factMoved, now, cancellationToken).ConfigureAwait(false);
                updated++;
                continue;
            }

            await InsertAsync(
                conn, tx, fact, card, cardType, Carried(importedCards, card.Key), now, cancellationToken).ConfigureAwait(false);
            added++;
        }

        // Held cards are not in the map so they are never named as orphaned.
        return new FlashcardMaterializeResult(added, updated, existing.Values.ToArray(), restored);
    }

    public async Task RefreshAsync(
        SqliteConnection conn, SqliteTransaction tx, FlashcardCardType type, FlashcardFact fact,
        string cardId, string layoutKey, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var card = FlashcardGeneration.Generate(type, fact)
            .FirstOrDefault(c => string.Equals(c.Key, layoutKey, StringComparison.Ordinal));
        if (card is null)
            return;

        await UpdateAsync(conn, tx, cardId, fact, card, CardTypeOf(type), false, now, cancellationToken).ConfigureAwait(false);
    }

    private static FlashcardType CardTypeOf(FlashcardCardType type) => type.Generator switch
    {
        FlashcardGenerators.Cloze => FlashcardType.Cloze,
        FlashcardGenerators.Occlusion => FlashcardType.Occlusion,
        _ => FlashcardType.Classic,
    };

    /// <summary>Null for a card the person deleted or whose permanent delete has begun.</summary>
    private static async Task<string?> TakeBackAsync(
        SqliteConnection conn, SqliteTransaction tx, string cardId, CancellationToken cancellationToken)
    {
        string? entryId;
        await using (var read = conn.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = """
                SELECT c.TrashId FROM FlashcardCards c
                JOIN FlashcardDecks d ON d.Id = c.DeckId AND d.TrashId IS NULL
                JOIN TrashEntries e ON e.Id = c.TrashId AND e.Kind = $kind AND e.State IN ('prepared', 'held')
                WHERE c.Id = $id AND c.TrashId IS NOT NULL AND c.SweptTrashId = c.TrashId
                  AND NOT EXISTS (SELECT 1 FROM FlashcardDecks x WHERE x.TrashId = c.TrashId)
                  AND NOT EXISTS (SELECT 1 FROM LibraryFolders x WHERE x.TrashId = c.TrashId)
                  AND NOT EXISTS (SELECT 1 FROM FlashcardFacts x WHERE x.TrashId = c.TrashId);
                """;
            read.Parameters.AddWithValue("$id", cardId);
            read.Parameters.AddWithValue("$kind", FlashcardCardTrashSource.TrashKind);
            entryId = await read.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
        }

        if (entryId is null)
            return null;

        await using var clear = conn.CreateCommand();
        clear.Transaction = tx;
        clear.CommandText = "UPDATE FlashcardCards SET TrashId = NULL, SweptTrashId = NULL, SweptMaskJson = NULL WHERE Id = $id;";
        clear.Parameters.AddWithValue("$id", cardId);
        await clear.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        return entryId;
    }

    private async Task UpdateAsync(
        SqliteConnection conn, SqliteTransaction tx, string cardId, FlashcardFact fact,
        FlashcardGeneratedCard generated, FlashcardType cardType, bool factMoved, DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var current = await _cards.GetAsync(conn, cardId, cancellationToken).ConfigureAwait(false);
        if (current is null)
            return;

        // Suspension and the flag stay with the card and the deck only moves with the material.
        await _cards.UpdateAsync(conn, tx, current with
        {
            DeckId = factMoved ? fact.DeckId : current.DeckId,
            Type = cardType,
            Front = generated.Front,
            Back = generated.Back,
            Tags = fact.Tags,
            Attachments = Sided(generated),
            SourceInfo = fact.SourceInfo,
            UpdatedAt = now,
        }, cancellationToken).ConfigureAwait(false);
    }

    private async Task InsertAsync(
        SqliteConnection conn, SqliteTransaction tx, FlashcardFact fact,
        FlashcardGeneratedCard generated, FlashcardType cardType, FlashcardImportedCard? carried,
        DateTimeOffset now, CancellationToken cancellationToken)
    {
        var card = new Flashcard(
            Id: Guid.NewGuid().ToString("N"),
            DeckId: fact.DeckId,
            Type: cardType,
            Front: generated.Front,
            Back: generated.Back,
            Tags: fact.Tags,
            State: carried?.State ?? FlashcardCardState.Active,
            IsFlagged: fact.IsFlagged,
            Attachments: Sided(generated),
            SourceInfo: fact.SourceInfo,
            FrontBlocks: null,
            BackBlocks: null,
            CreatedAt: now,
            UpdatedAt: now,
            FactId: fact.Id,
            LayoutKey: generated.Key);

        var schedule = carried?.Schedule?.ToSchedule(card.Id) ?? FlashcardSchedule.NewFor(card.Id, now);

        await _cards.InsertAsync(conn, tx, card, cancellationToken).ConfigureAwait(false);
        await _schedules.UpsertAsync(conn, tx, schedule, cancellationToken).ConfigureAwait(false);
    }

    private static FlashcardImportedCard? Carried(
        IReadOnlyDictionary<string, FlashcardImportedCard>? importedCards, string layoutKey) =>
        importedCards is not null && importedCards.TryGetValue(layoutKey, out var carried) ? carried : null;

    /// <summary>A card has only two places for media. Each attachment is tagged with its side.</summary>
    private static IReadOnlyList<FlashcardAttachment> Sided(FlashcardGeneratedCard generated) =>
    [
        .. generated.FrontMedia.Select(a => a with { Side = FlashcardAttachment.FrontSide }),
        .. generated.BackMedia.Select(a => a with { Side = FlashcardAttachment.BackSide }),
    ];
}
