using System.Collections.Generic;

namespace Mnemo.Core.Models.Flashcards;

/// <summary>Undo takes back exactly these values.</summary>
public sealed record FlashcardReviewReceipt(long ReviewId, FlashcardLeechMark? Leech, IReadOnlyList<string> SiblingsHeld);
