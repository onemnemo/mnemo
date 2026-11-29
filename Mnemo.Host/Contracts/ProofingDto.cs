using System.Collections.Generic;

namespace Mnemo.Host.Contracts;

/// <summary>One language a check can run in.</summary>
/// <param name="Name">The client prints it when Intl.DisplayNames has no name for the language.</param>
/// <param name="Revision">Changes when an imported dictionary is replaced.</param>
public sealed record ProofingLanguageDto(
    string Id,
    string Name,
    string Region,
    bool Installed,
    bool Bundled,
    string Source,
    string State,
    bool Removable,
    string Revision);

public sealed record NoteProofingDto(
    string Mode,
    IReadOnlyList<string> Languages,
    IReadOnlyList<string> Effective);

/// <summary>Clients read languages from here only. Note is null unless the request named a note.</summary>
public sealed record ProofingStatusDto(
    bool Enabled,
    IReadOnlyList<string> Active,
    IReadOnlyList<ProofingLanguageDto> Languages,
    int PersonalWordCount,
    NoteProofingDto? Note);

public sealed record ProofingParagraphDto(string? Id, string? Text);

/// <summary>Languages may only narrow what the note or the settings resolve to. Other languages are ignored.</summary>
public sealed record ProofingCheckRequestDto(
    IReadOnlyList<string>? Languages,
    string? NoteId,
    IReadOnlyList<ProofingParagraphDto>? Paragraphs);

public sealed record ProofingFixDto(string Replacement, string? Label);

/// <summary>Start and End are UTF-16 offsets into the sent paragraph text. End is exclusive.</summary>
public sealed record ProofingIssueDto(
    int Start,
    int End,
    string Text,
    string Kind,
    string Tone,
    string? RuleId,
    string? TitleKey,
    string? MessageKey,
    IReadOnlyList<ProofingFixDto>? Fixes);

public sealed record ProofingParagraphResultDto(string Id, IReadOnlyList<ProofingIssueDto> Issues);

/// <summary>A client drops an answer whose languages no longer match.</summary>
public sealed record ProofingCheckResponseDto(
    IReadOnlyList<string> Languages,
    IReadOnlyList<ProofingParagraphResultDto> Paragraphs);

public sealed record ProofingSuggestRequestDto(
    IReadOnlyList<string>? Languages,
    string? NoteId,
    string? Text,
    int Start,
    int End,
    string? RuleId);

/// <summary>The best replacement comes first. At most eight are sent.</summary>
public sealed record ProofingSuggestResponseDto(IReadOnlyList<ProofingFixDto> Suggestions);

public sealed record ProofingPersonalWordDto(string Word, string? Language, string AddedAt);

/// <summary>Outcome is set only by an addition and tells a stored word from one already present.</summary>
public sealed record ProofingPersonalWordsDto(IReadOnlyList<ProofingPersonalWordDto> Words, string? Outcome = null);

public sealed record ProofingPersonalWordRequestDto(string? Word, string? Language);

public sealed record ProofingNoteIgnoresDto(IReadOnlyList<string> Words);

public sealed record ProofingNoteIgnoreRequestDto(string? Word);

/// <summary>Mode default follows the languages in settings. Custom uses Languages. Off turns proofing off.</summary>
public sealed record ProofingNoteLanguagesRequestDto(string? Mode, IReadOnlyList<string>? Languages);
