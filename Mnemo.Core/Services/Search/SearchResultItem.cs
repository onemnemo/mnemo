using System;
using System.Threading.Tasks;

namespace Mnemo.Core.Services.Search;

public sealed class SearchResultItem
{
    public required string Id { get; init; }
    public SearchResultType Type { get; init; } = SearchResultType.Unknown;
    public required string ProviderId { get; init; }
    public required string Title { get; init; }
    public string? Subtitle { get; init; }
    public string? Preview { get; init; }
    public string GroupName { get; init; } = string.Empty;
    public string? GroupId { get; init; }

    /// <summary>The library folder holding a note or map hit, null at the root.</summary>
    public string? FolderId { get; init; }

    /// <summary>The deck holding a card hit.</summary>
    public string? DeckId { get; init; }

    /// <summary>When a note or map hit last changed.</summary>
    public DateTime? ModifiedAt { get; init; }
    public double Score { get; init; }
    public string? Href { get; init; }
    public SearchNavigationTarget? NavigationTarget { get; init; }
    public Func<Task>? OnNavigateAsync { get; init; }
    public FlashcardSearchMetadata? Flashcard { get; init; }
    public object? Payload { get; init; }
}
