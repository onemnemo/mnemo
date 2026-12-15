namespace Mnemo.Core.Models.Flashcards;

/// <summary>One set of scheduling settings as canonical text with the hash that is its id.</summary>
public sealed record FlashcardSchedulingSettings(string Id, string Json);
