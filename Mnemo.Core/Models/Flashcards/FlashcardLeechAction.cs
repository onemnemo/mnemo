namespace Mnemo.Core.Models.Flashcards;

/// <summary>No interval fixes a card that keeps being forgotten.</summary>
public enum FlashcardLeechAction
{
    None = 0,

    Tag = 1,

    Suspend = 2
}
