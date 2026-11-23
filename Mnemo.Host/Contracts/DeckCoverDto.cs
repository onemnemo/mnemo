using Mnemo.Core.Models.Flashcards;
using Mnemo.Host.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>A deck's first card for its library tile.</summary>
public sealed record DeckCoverDto(string Type, string Front)
{
    public static DeckCoverDto FromModel(FlashcardDeckCover model) => new(FlashcardWire.Type(model.Type), model.Front);
}
