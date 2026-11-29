namespace Mnemo.Core.Models.Flashcards;

/// <summary>Each flag is set only when the grade made the change. Undo clears only these flags and leaves an earlier tag or manual suspension alone.</summary>
public sealed record FlashcardLeechMark(bool TagAdded, bool Suspended);
