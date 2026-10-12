namespace Mnemo.Core.Models.Flashcards;

/// <summary>One set of scheduling settings: its canonical text and the hash that names it.</summary>
public sealed record FlashcardSchedulingSettings(string Id, string Json);
