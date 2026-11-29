using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Generation;

/// <summary>A card with no material gets one here. Later saves fill in the rest of a cloze.</summary>
internal static class FlashcardCardMaterial
{
    /// <summary>A cloze card shows only the deletion it stands for rather than the raw markers.</summary>
    public static (FlashcardFact Fact, Flashcard Card) For(Flashcard card, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(card);

        var ordinals = card.Type == FlashcardType.Cloze
            ? FlashcardGeneration.ClozeOrdinals(card.Front)
            : [];
        // Without a marker a cloze card would generate nothing so it falls back to basic.
        var asCloze = ordinals.Count > 0;

        var (typeId, sourceFieldId, extraFieldId) = asCloze
            ? (FlashcardCardType.ClozeId, FlashcardCardType.ClozeTextFieldId, FlashcardCardType.ClozeExtraFieldId)
            : (FlashcardCardType.BasicId, FlashcardCardType.BasicFrontFieldId, FlashcardCardType.BasicBackFieldId);

        var fact = new FlashcardFact(
            Id: Guid.NewGuid().ToString("N"),
            DeckId: card.DeckId,
            TypeId: typeId,
            Values: new Dictionary<string, string>(StringComparer.Ordinal)
            {
                [sourceFieldId] = card.Front,
                [extraFieldId] = card.Back,
            },
            Media: MediaByField(card.Attachments, sourceFieldId, extraFieldId),
            Tags: card.Tags,
            IsFlagged: card.IsFlagged,
            SourceInfo: card.SourceInfo,
            CreatedAt: card.CreatedAt == default ? now : card.CreatedAt,
            UpdatedAt: card.UpdatedAt == default ? now : card.UpdatedAt);

        // A cloze typed card on basic material would show cloze styling over a plain answer.
        if (!asCloze)
        {
            return (fact, card with
            {
                FactId = fact.Id,
                LayoutKey = FlashcardCardType.RecognitionLayoutId,
                Type = FlashcardType.Classic,
            });
        }

        var lowest = ordinals[0];
        var extra = card.Back.Trim();
        return (fact, card with
        {
            FactId = fact.Id,
            LayoutKey = FlashcardGeneration.ClozeKey(lowest),
            Front = FlashcardGeneration.MaskCloze(card.Front, lowest, reveal: false),
            Back = JoinParagraphs(FlashcardGeneration.MaskCloze(card.Front, lowest, reveal: true), extra),
        });
    }

    private static IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>> MediaByField(
        IReadOnlyList<FlashcardAttachment> attachments,
        string frontFieldId,
        string backFieldId)
    {
        var media = new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(StringComparer.Ordinal);
        if (attachments.Count == 0)
            return media;

        var front = attachments.Where(a => !IsBack(a)).ToArray();
        var back = attachments.Where(IsBack).ToArray();
        if (front.Length > 0)
            media[frontFieldId] = front;
        if (back.Length > 0)
            media[backFieldId] = back;
        return media;
    }

    private static bool IsBack(FlashcardAttachment attachment) =>
        string.Equals(attachment.Side, FlashcardAttachment.BackSide, StringComparison.OrdinalIgnoreCase);

    private static string JoinParagraphs(params string[] parts) =>
        string.Join("\n\n", parts.Where(p => !string.IsNullOrEmpty(p)));
}
