using System;
using System.Collections.Generic;

namespace Mnemo.Core.Models.Mindmap;

// Cross-document references store the referenced entity's GUID and resolve at render time.

public sealed record TextContent : IElementContent
{
    public string Text { get; init; } = string.Empty;

    /// <summary>Text is recomputed from runs on every write. Null means an unformatted node, and so does every node stored before runs existed.</summary>
    public IReadOnlyList<InlineSpan>? Runs { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Text;
}

/// <summary>Stored through the image asset service. Never inline bytes.</summary>
public sealed record ImageContent : IElementContent
{
    public required string AssetId { get; init; }

    public string? Caption { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Image;
}

public sealed record LinkContent : IElementContent
{
    public required string Url { get; init; }

    public string? Title { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Link;
}

/// <summary>Resolves lazily at render time.</summary>
public sealed record FlashcardContent : IElementContent
{
    public required string DeckId { get; init; }

    public string? CardId { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Flashcard;
}

/// <summary>Resolves lazily at render time.</summary>
public sealed record NoteContent : IElementContent
{
    public required string NoteId { get; init; }

    public string? BlockId { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Note;
}

public sealed record TaskContent : IElementContent
{
    public string Text { get; init; } = string.Empty;

    public IReadOnlyList<InlineSpan>? Runs { get; init; }

    public bool Done { get; init; }

    public DateTime? Due { get; init; }

    public string TypeDiscriminator => ElementContentDiscriminators.Task;
}

public sealed record CodeContent : IElementContent
{
    public string Language { get; init; } = string.Empty;

    public string Source { get; init; } = string.Empty;

    public string TypeDiscriminator => ElementContentDiscriminators.Code;
}

/// <summary>Retired. Stored rows read back as a TextContent holding one EquationSpan. The record stays for old documents.</summary>
public sealed record MathContent : IElementContent
{
    public string Latex { get; init; } = string.Empty;

    public string TypeDiscriminator => ElementContentDiscriminators.Math;
}
