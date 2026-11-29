using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Generation;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Material whose rebuild would drop a card is left alone for the person to fix in the editor.</summary>
internal static class FlashcardClozeWrapRepair
{
    public static async Task ApplyAsync(FlashcardMigrationContext context)
    {
        var candidates = await ReadCandidateFactIdsAsync(context).ConfigureAwait(false);
        if (candidates.Count == 0)
            return;

        var types = new CardTypeRepository();
        var facts = new FactRepository();
        var cards = new CardRepository();
        var materializer = new FlashcardCardMaterializer(cards, new ScheduleRepository(), facts);
        var now = context.Time.GetUtcNow();

        foreach (var factId in candidates)
        {
            var fact = await facts.GetAsync(context.Connection, factId, context.CancellationToken).ConfigureAwait(false);
            if (fact is null)
                continue;

            var type = await types.GetAsync(context.Connection, fact.TypeId, context.CancellationToken).ConfigureAwait(false);
            if (type is null)
                continue;

            if (!await IsWorthRebuildingAsync(context, cards, facts, type, fact).ConfigureAwait(false))
                continue;

            // The fact's own deck is passed so nothing is treated as a move.
            await materializer.ApplyAsync(
                context.Connection,
                context.Transaction,
                type,
                fact,
                previousDeckId: fact.DeckId,
                importedCards: null,
                now,
                generatedBefore: null,
                context.CancellationToken).ConfigureAwait(false);
        }
    }

    private static async Task<IReadOnlyList<string>> ReadCandidateFactIdsAsync(FlashcardMigrationContext context)
    {
        await using var cmd = context.CreateCommand();
        cmd.CommandText = """
            SELECT DISTINCT f.Id
            FROM FlashcardFacts f
            JOIN FlashcardCardTypes t ON t.Id = f.TypeId
            JOIN FlashcardCards c ON c.FactId = f.Id
            WHERE t.Generator = $cloze
              AND f.TrashId IS NULL
              AND (c.Front LIKE '%{{c%' OR c.Back LIKE '%{{c%');
            """;
        cmd.Parameters.AddWithValue("$cloze", FlashcardGenerators.Cloze);

        var ids = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(context.CancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(context.CancellationToken).ConfigureAwait(false))
            ids.Add(reader.GetString(0));
        return ids;
    }

    private static async Task<bool> IsWorthRebuildingAsync(
        FlashcardMigrationContext context,
        ICardRepository cards,
        IFactRepository facts,
        FlashcardCardType type,
        FlashcardFact fact)
    {
        var generated = FlashcardGeneration.Generate(type, fact);
        if (generated.Count == 0)
            return false;

        var keys = await facts.GetCardKeysAsync(context.Connection, fact.Id, context.CancellationToken).ConfigureAwait(false);
        var live = new Dictionary<string, string>(StringComparer.Ordinal);
        var held = new HashSet<string>(StringComparer.Ordinal);
        foreach (var key in keys)
        {
            if (key.IsHeld)
                held.Add(key.LayoutKey);
            else
                live[key.LayoutKey] = key.CardId;
        }

        var produced = new HashSet<string>(StringComparer.Ordinal);
        foreach (var card in generated)
            produced.Add(card.Key);

        // A live card with no layout would be swept and lose its history so the material is left alone.
        foreach (var layoutKey in live.Keys)
        {
            if (!produced.Contains(layoutKey))
                return false;
        }

        foreach (var card in generated)
        {
            if (held.Contains(card.Key))
                continue;

            if (!live.TryGetValue(card.Key, out var cardId))
                return true;

            var stored = await cards.GetAsync(context.Connection, cardId, context.CancellationToken).ConfigureAwait(false);
            if (stored is null)
                return true;

            if (!string.Equals(stored.Front, card.Front, StringComparison.Ordinal)
                || !string.Equals(stored.Back, card.Back, StringComparison.Ordinal))
                return true;
        }

        return false;
    }
}
