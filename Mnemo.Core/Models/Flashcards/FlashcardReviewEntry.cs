namespace Mnemo.Core.Models.Flashcards;

/// <remarks>Leech is set only on the grade that crosses the lapse threshold. It applies to the stored card.</remarks>
public sealed record FlashcardReviewEntry(
    FlashcardSchedule UpdatedSchedule,
    FlashcardReviewLog Review,
    bool IntroducedNewCard,
    string LocalDay,
    FlashcardLeechAction? Leech = null,
    DateTimeOffset? BurySiblingsUntil = null,
    bool ChargesReviewCap = true,
    FlashcardSchedulingSettings? Settings = null);
