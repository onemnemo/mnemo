using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services.Proofing;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Modules.Proofing;

namespace Mnemo.Host.Proofing;

// The batch is bounded so a client cannot make the host hold an unbounded document.
public static class ProofingEndpoints
{
    public const int MaxParagraphs = 200;

    // Ids are echoed back so the bound counts them too.
    public const int MaxCharacters = 200_000;

    // Short ids keep the echoed ids from carrying data.
    public const int MaxParagraphIdLength = 64;

    // Matches the tokenizer so a stored word is one the checker can look at.
    public const int MaxWordLength = ProofingTokenizer.MaxWordLength;

    // Stops a broken dictionary from holding a request open forever.
    public static readonly TimeSpan DefaultLoadTimeout = TimeSpan.FromSeconds(30);

    // loadTimeout exists so tests can reach the timeout path.
    public static void MapProofing(this IEndpointRouteBuilder endpoints, TimeSpan? loadTimeout = null)
    {
        var deadlineAfter = loadTimeout ?? DefaultLoadTimeout;

        endpoints.MapGet("/api/proofing/status", async (
            [FromQuery] string? noteId,
            IProofingService proofing,
            CancellationToken cancellationToken) =>
        {
            if (BadOptionalNoteIdOrNull(noteId) is { } badNote)
                return badNote;

            var status = await proofing.GetStatusAsync(noteId, cancellationToken).ConfigureAwait(false);
            return Results.Json(ToDto(status));
        });

        endpoints.MapPost("/api/proofing/check", async (
            ProofingCheckRequestDto? body,
            IProofingService proofing,
            CancellationToken cancellationToken) =>
        {
            if (BadOptionalNoteIdOrNull(body?.NoteId) is { } badNote)
                return badNote;

            var paragraphs = body?.Paragraphs ?? [];
            if (paragraphs.Count > MaxParagraphs)
                return TooLarge($"A check carries at most {MaxParagraphs} paragraphs.");

            // A null entry would throw NullReferenceException and report an internal error instead of a bad request.
            if (paragraphs.Any(p => p is null || string.IsNullOrEmpty(p.Id) || p.Id.Length > MaxParagraphIdLength))
            {
                return Results.Json(
                    new ErrorDto(
                        "proofing_paragraph_invalid",
                        $"Every paragraph needs an id of at most {MaxParagraphIdLength} characters and must not be null."),
                    statusCode: StatusCodes.Status400BadRequest);
            }

            var characters = paragraphs.Sum(p => (p.Id?.Length ?? 0) + (p.Text?.Length ?? 0));
            if (characters > MaxCharacters)
                return TooLarge($"A check carries at most {MaxCharacters} characters.");

            var languages = await ResolveAsync(proofing, body?.Languages, body?.NoteId, cancellationToken)
                .ConfigureAwait(false);

            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            deadline.CancelAfter(deadlineAfter);

            var results = new List<ProofingParagraphResultDto>(paragraphs.Count);
            try
            {
                foreach (var paragraph in paragraphs)
                {
                    var issues = await proofing
                        .CheckAsync(languages, body?.NoteId, paragraph.Text ?? string.Empty, deadline.Token)
                        .ConfigureAwait(false);

                    results.Add(new ProofingParagraphResultDto(paragraph.Id!, [.. issues.Select(ToDto)]));
                }
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                // 503 rather than 500 since the client can retry.
                return Results.Json(
                    new ErrorDto("proofing_loading", "The dictionary is still loading."),
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            return Results.Json(new ProofingCheckResponseDto(languages, results));
        });

        endpoints.MapPost("/api/proofing/suggest", async (
            ProofingSuggestRequestDto? body,
            IProofingService proofing,
            CancellationToken cancellationToken) =>
        {
            if (BadOptionalNoteIdOrNull(body?.NoteId) is { } badNote)
                return badNote;

            var text = body?.Text ?? string.Empty;
            var start = body?.Start ?? 0;
            var end = body?.End ?? 0;

            if (SplitsASurrogatePair(text, start, end))
            {
                return Results.Json(
                    new ErrorDto("proofing_range_invalid", "The range falls inside a surrogate pair."),
                    statusCode: StatusCodes.Status400BadRequest);
            }

            var languages = await ResolveAsync(proofing, body?.Languages, body?.NoteId, cancellationToken)
                .ConfigureAwait(false);
            var fixes = await proofing
                .SuggestAsync(languages, text, start, end, body?.RuleId, cancellationToken)
                .ConfigureAwait(false);

            return Results.Json(new ProofingSuggestResponseDto([.. fixes.Select(ToDto)]));
        });

        endpoints.MapProofingWordLists();
        endpoints.MapProofingNoteLanguages();
        endpoints.MapProofingDictionaries();
    }

    // A hint outside the set is ignored so a stale client cannot change the language of a check.
    private static async Task<IReadOnlyList<string>> ResolveAsync(
        IProofingService proofing,
        IReadOnlyList<string>? requested,
        string? noteId,
        CancellationToken ct)
    {
        var effective = string.IsNullOrWhiteSpace(noteId)
            ? await proofing.ResolveActiveAsync(ct).ConfigureAwait(false)
            : (await proofing.ResolveForNoteAsync(noteId, ct).ConfigureAwait(false)).Effective;

        if (requested is null || requested.Count == 0)
            return effective;

        var narrowed = new List<string>(requested.Count);
        foreach (var id in requested)
        {
            var match = effective.FirstOrDefault(e => string.Equals(e, id, StringComparison.OrdinalIgnoreCase));
            if (match is null)
                return effective;

            if (!narrowed.Contains(match, StringComparer.Ordinal))
                narrowed.Add(match);
        }

        return narrowed;
    }

    internal static async Task<IResult> NoteLanguagesAsync(IProofingService proofing, string noteId, CancellationToken ct)
    {
        var note = await proofing.ResolveForNoteAsync(noteId, ct).ConfigureAwait(false);
        return Results.Json(ToDto(note));
    }

    internal static IResult Refuse(string code, string message, int statusCode = StatusCodes.Status400BadRequest) =>
        Results.Json(new ErrorDto(code, message), statusCode: statusCode);

    // Offsets can go stale after an edit so the client should check again.
    private static bool SplitsASurrogatePair(string text, int start, int end)
    {
        if (start < 0 || end > text.Length || end <= start)
            return false;

        return IsInsideAPair(text, start) || IsInsideAPair(text, end);
    }

    private static bool IsInsideAPair(string text, int index) =>
        index > 0
        && index < text.Length
        && char.IsLowSurrogate(text[index])
        && char.IsHighSurrogate(text[index - 1]);

    // Both per-note stores are keyed by note id so an unchecked id would become a permanent row.
    internal static IResult? BadNoteIdOrNull(string noteId) =>
        Guid.TryParse(noteId, out _)
            ? null
            : Results.Json(
                new ErrorDto("proofing_note_invalid", "A note id must be a GUID."),
                statusCode: StatusCodes.Status400BadRequest);

    // Empty means the request is not about one note.
    private static IResult? BadOptionalNoteIdOrNull(string? noteId) =>
        string.IsNullOrWhiteSpace(noteId) ? null : BadNoteIdOrNull(noteId);

    private static IResult TooLarge(string message) => Results.Json(
        new ErrorDto("proofing_batch_too_large", message),
        statusCode: StatusCodes.Status413PayloadTooLarge);

    private static ProofingStatusDto ToDto(ProofingStatus status) => new(
        status.Enabled,
        status.Active,
        [.. status.Languages.Select(ToDto)],
        status.PersonalWordCount,
        status.Note is null ? null : ToDto(status.Note));

    internal static ProofingLanguageDto ToDto(ProofingLanguageStatus l) => new(
        l.Id, l.Name, l.Region, l.Installed, l.Bundled, l.Source, l.State, l.Removable, l.Revision);

    private static NoteProofingDto ToDto(NoteProofing note) => new(note.Mode, note.Languages, note.Effective);

    private static ProofingIssueDto ToDto(ProofingIssue issue) => new(
        issue.Start,
        issue.End,
        issue.Text,
        issue.Kind,
        issue.Tone,
        issue.RuleId,
        issue.TitleKey,
        issue.MessageKey,
        issue.Fixes.Count == 0 ? null : [.. issue.Fixes.Select(ToDto)]);

    private static ProofingFixDto ToDto(ProofingFix fix) => new(fix.Replacement, fix.Label);
}
