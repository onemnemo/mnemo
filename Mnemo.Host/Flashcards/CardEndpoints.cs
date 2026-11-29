using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Flashcards.Trash;

namespace Mnemo.Host.Flashcards;

/// <remarks>The query applies no preset limits. The header's due count can be lower than the Due filter's list.</remarks>
public static class CardEndpoints
{
    private const int DefaultPageSize = 50;
    private const int MaxPageSize = 200;

    private const int TagScanPageSize = 500;

    public static void MapFlashcardCards(this IEndpointRouteBuilder endpoints)
    {
        MapQueries(endpoints);
        MapCardCrud(endpoints);
        MapBatchOperations(endpoints);
    }

    private static void MapQueries(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/decks/{deckId}/cards", async (
            string deckId,
            string? text,
            string? state,
            string? tag,
            string? sort,
            bool? desc,
            int? offset,
            int? limit,
            string? type,
            int? minLapses,
            int? maxLapses,
            IFlashcardCardService cards,
            CancellationToken cancellationToken) =>
        {
            // Clamped here because the repository echoes its input and the range label needs the used values.
            var query = new FlashcardCardQuery(
                deckId,
                text,
                FlashcardWire.ParseStateFilter(state),
                tag,
                FlashcardWire.ParseSort(sort),
                desc ?? false,
                Math.Max(0, offset ?? 0),
                Math.Clamp(limit ?? DefaultPageSize, 1, MaxPageSize),
                FlashcardWire.ParseTypeOrNull(type),
                minLapses is { } min ? Math.Max(0, min) : null,
                maxLapses is { } max ? Math.Max(0, max) : null);

            var page = await cards.ListCardsAsync(query, cancellationToken).ConfigureAwait(false);
            return CardPageDto.FromModel(page);
        });

        endpoints.MapGet("/api/cards", async (
            string? deckId,
            string? text,
            string? state,
            string? tag,
            string? sort,
            bool? desc,
            int? offset,
            int? limit,
            string? type,
            int? minLapses,
            int? maxLapses,
            string? cardTypeId,
            IFlashcardCardService cards,
            CancellationToken cancellationToken) =>
        {
            var query = new FlashcardCardQuery(
                string.IsNullOrWhiteSpace(deckId) ? null : deckId,
                text,
                FlashcardWire.ParseStateFilter(state),
                tag,
                FlashcardWire.ParseSort(sort),
                desc ?? false,
                Math.Max(0, offset ?? 0),
                Math.Clamp(limit ?? DefaultPageSize, 1, MaxPageSize),
                FlashcardWire.ParseTypeOrNull(type),
                minLapses is { } min ? Math.Max(0, min) : null,
                maxLapses is { } max ? Math.Max(0, max) : null,
                string.IsNullOrWhiteSpace(cardTypeId) ? null : cardTypeId);

            var page = await cards.ListCardsAsync(query, cancellationToken).ConfigureAwait(false);
            return CardPageDto.FromModel(page);
        });

        // The card service has no tag query. The tags come from a sweep on the server.
        endpoints.MapGet("/api/decks/{deckId}/card-tags", async (
            string deckId,
            IFlashcardCardService cards,
            CancellationToken cancellationToken) =>
            await SweepTagsAsync(cards, deckId, cancellationToken).ConfigureAwait(false));

        endpoints.MapGet("/api/card-tags", async (
            IFlashcardCardService cards,
            CancellationToken cancellationToken) =>
            await SweepTagsAsync(cards, null, cancellationToken).ConfigureAwait(false));
    }

    private static async Task<List<string>> SweepTagsAsync(IFlashcardCardService cards, string? deckId, CancellationToken cancellationToken)
    {
        var tags = new SortedSet<string>(StringComparer.CurrentCultureIgnoreCase);
        for (var offset = 0; ; offset += TagScanPageSize)
        {
            var page = await cards
                .ListCardsAsync(new FlashcardCardQuery(deckId, Offset: offset, Limit: TagScanPageSize), cancellationToken)
                .ConfigureAwait(false);

            foreach (var view in page.Items)
            {
                foreach (var tag in view.Card.Tags)
                    tags.Add(tag);
            }

            if (offset + TagScanPageSize >= page.TotalCount)
                break;
        }

        return tags.ToList();
    }

    private static void MapCardCrud(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/cards/{id}", async (
            string id, IFlashcardCardService cards, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var card = await cards.GetCardAsync(id, cancellationToken).ConfigureAwait(false);
            if (card is null)
                return Results.NotFound(new ErrorDto("unknown_card", $"No card '{id}'."));

            var occlusion = await new OcclusionPayloadReader(facts).ReadAsync(card, cancellationToken).ConfigureAwait(false);
            return Results.Ok(CardDto.FromModel(card) with { Occlusion = occlusion });
        });

        endpoints.MapGet("/api/flashcards/cards/{id}/view", async (
            string id,
            IFlashcardCardService cards,
            IFlashcardStudyService study,
            IFlashcardFactService facts,
            CancellationToken cancellationToken) =>
        {
            var card = await cards.GetCardAsync(id, cancellationToken).ConfigureAwait(false);
            var schedule = card is null ? null : await study.GetScheduleAsync(id, cancellationToken).ConfigureAwait(false);
            if (card is null || schedule is null)
                return Results.NotFound(new ErrorDto("unknown_card", $"No card '{id}'."));

            var occlusion = await new OcclusionPayloadReader(facts).ReadAsync(card, cancellationToken).ConfigureAwait(false);
            return Results.Ok(new CardViewDto(CardDto.FromModel(card) with { Occlusion = occlusion }, CardScheduleDto.FromModel(schedule)));
        });

        endpoints.MapPost("/api/decks/{deckId}/cards", async (
            string deckId,
            CreateCardDto body,
            IFlashcardCardService cards,
            IFlashcardLibraryService library,
            CancellationToken cancellationToken) =>
        {
            var front = body.Front?.Trim();
            if (string.IsNullOrEmpty(front))
                return Results.BadRequest(new ErrorDto("invalid_front", "A card front is required."));
            if (FlashcardTextValidation.TooLong(front, FlashcardTextLimits.MaxFieldValueLength, "invalid_front", "A card front", out var frontError))
                return frontError;

            var back = body.Back?.Trim() ?? string.Empty;
            if (FlashcardTextValidation.TooLong(back, FlashcardTextLimits.MaxFieldValueLength, "invalid_back", "A card back", out var backError))
                return backError;

            // Without this the missing deck shows as an opaque 500 from a foreign-key violation.
            var deck = await library.GetDeckAsync(deckId, cancellationToken).ConfigureAwait(false);
            if (deck is null)
                return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{deckId}'."));

            if (!TryResolveAttachments(body.Attachments, Array.Empty<FlashcardAttachment>(), out var attachments, out var attachmentError))
                return Results.BadRequest(attachmentError);

            var draft = new FlashcardCardDraft(
                deckId,
                FlashcardWire.ParseType(body.Type),
                front,
                back,
                FlashcardTextValidation.NormalizeTags(body.Tags),
                attachments);

            var card = await cards.CreateCardAsync(draft, cancellationToken).ConfigureAwait(false);
            return Results.Ok(CardDto.FromModel(card));
        });

        endpoints.MapPut("/api/cards/{id}", async (
            string id,
            UpdateCardDto body,
            IFlashcardCardService cards,
            IFlashcardLibraryService library,
            CancellationToken cancellationToken) =>
        {
            var front = body.Front?.Trim();
            if (string.IsNullOrEmpty(front))
                return Results.BadRequest(new ErrorDto("invalid_front", "A card front is required."));
            if (FlashcardTextValidation.TooLong(front, FlashcardTextLimits.MaxFieldValueLength, "invalid_front", "A card front", out var frontError))
                return frontError;

            var back = body.Back?.Trim() ?? string.Empty;
            if (FlashcardTextValidation.TooLong(back, FlashcardTextLimits.MaxFieldValueLength, "invalid_back", "A card back", out var backError))
                return backError;

            var existing = await cards.GetCardAsync(id, cancellationToken).ConfigureAwait(false);
            if (existing is null)
                return Results.NotFound(new ErrorDto("unknown_card", $"No card '{id}'."));

            // Cards made from material are rebuilt on every save and this route refuses them.
            if (existing.FactId is not null)
                return Results.Conflict(new ErrorDto("card_has_material", "This card is made from material. Edit the material instead."));

            var deckId = existing.DeckId;
            if (!string.IsNullOrWhiteSpace(body.DeckId) && body.DeckId != deckId)
            {
                var target = await library.GetDeckAsync(body.DeckId, cancellationToken).ConfigureAwait(false);
                if (target is null)
                    return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{body.DeckId}'."));
                deckId = body.DeckId;
            }

            if (!TryResolveAttachments(body.Attachments, existing.Attachments, out var attachments, out var attachmentError))
                return Results.BadRequest(attachmentError);

            var updated = existing with
            {
                DeckId = deckId,
                Type = FlashcardWire.ParseType(body.Type),
                Front = front,
                Back = back,
                Tags = FlashcardTextValidation.NormalizeTags(body.Tags),
                Attachments = attachments,
                // A content edit must clear the cached blocks or the card keeps its old body.
                FrontBlocks = null,
                BackBlocks = null,
            };

            await cards.UpdateCardAsync(updated, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });
    }

    /// <summary>Attachments are sized from the file on disk so a client cannot claim a size it did not upload.</summary>
    private static bool TryResolveAttachments(
        IReadOnlyList<CardAttachmentInputDto>? inputs,
        IReadOnlyList<FlashcardAttachment> existing,
        out IReadOnlyList<FlashcardAttachment> resolved,
        out ErrorDto? error)
    {
        error = null;
        resolved = Array.Empty<FlashcardAttachment>();
        if (inputs is null || inputs.Count == 0)
            return true;

        var byId = existing.ToDictionary(a => a.Id, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var list = new List<FlashcardAttachment>(inputs.Count);

        foreach (var input in inputs)
        {
            var side = string.Equals(input.Side, FlashcardAttachment.BackSide, StringComparison.OrdinalIgnoreCase)
                ? FlashcardAttachment.BackSide
                : FlashcardAttachment.FrontSide;

            FlashcardAttachment? attachment = null;
            if (!string.IsNullOrEmpty(input.Id) && byId.TryGetValue(input.Id, out var carried))
            {
                attachment = carried with { Side = side, Caption = input.Caption };
            }
            else if (FlashcardAssetStore.ResolvePath(input.AssetId) is { } path && File.Exists(path))
            {
                var assetId = input.AssetId!;
                var displayName = string.IsNullOrWhiteSpace(input.DisplayName) ? assetId : input.DisplayName;
                attachment = new FlashcardAttachment(
                    Guid.NewGuid().ToString("N"),
                    side,
                    path,
                    displayName,
                    new FileInfo(path).Length,
                    input.Caption);
            }

            // A duplicate id would count one attachment twice against the per-side cap.
            if (attachment is null || !seen.Add(attachment.Id))
                continue;

            list.Add(attachment);
        }

        foreach (var side in new[] { FlashcardAttachment.FrontSide, FlashcardAttachment.BackSide })
        {
            var count = list.Count(a => string.Equals(a.Side, side, StringComparison.OrdinalIgnoreCase));
            if (count > IFlashcardCardService.MaxAttachmentsPerSide)
            {
                error = new ErrorDto(
                    "too_many_attachments",
                    $"A card side takes at most {IFlashcardCardService.MaxAttachmentsPerSide} attachments.");
                return false;
            }
        }

        resolved = list;
        return true;
    }

    private static void MapBatchOperations(IEndpointRouteBuilder endpoints)
    {
        // Cards deleted together share one batch so Undo restores everything the action took.
        endpoints.MapPost("/api/cards/delete", async (
            CardIdsDto body,
            ITrashService trash,
            CancellationToken cancellationToken) =>
        {
            var requests = Ids(body.CardIds)
                .Select(id => new TrashDeleteRequest(FlashcardCardTrashSource.TrashKind, id))
                .ToArray();
            if (requests.Length == 0)
                return Results.BadRequest(new ErrorDto("no_cards", "Deleting needs at least one card."));

            var action = await trash.DeleteAsync(requests, cancellationToken).ConfigureAwait(false);
            return Results.Ok(TrashActionDto.FromModel(action));
        }).RequireTrash();

        endpoints.MapPost("/api/cards/move", async (
            MoveCardsDto body,
            IFlashcardCardService cards,
            IFlashcardLibraryService library,
            CancellationToken cancellationToken) =>
        {
            var deck = await library.GetDeckAsync(body.TargetDeckId, cancellationToken).ConfigureAwait(false);
            if (deck is null)
                return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{body.TargetDeckId}'."));

            await cards.MoveCardsAsync(Ids(body.CardIds), body.TargetDeckId, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapPost("/api/cards/suspend", async (CardToggleDto body, IFlashcardCardService cards, CancellationToken cancellationToken) =>
        {
            await cards.SetSuspendedAsync(Ids(body.CardIds), body.Value, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapPost("/api/cards/flag", async (CardToggleDto body, IFlashcardCardService cards, CancellationToken cancellationToken) =>
        {
            await cards.SetFlaggedAsync(Ids(body.CardIds), body.Value, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });

        endpoints.MapPost("/api/cards/tag", async (AddCardTagDto body, IFlashcardCardService cards, CancellationToken cancellationToken) =>
        {
            var tag = (body.Tag ?? string.Empty).Trim();
            if (tag.Length > FlashcardTextLimits.MaxTagLength)
                tag = tag[..FlashcardTextLimits.MaxTagLength];

            await cards.AddTagAsync(Ids(body.CardIds), tag, cancellationToken).ConfigureAwait(false);
            return Results.NoContent();
        });
    }

    /// <summary>An absent or empty id list is a no-op and a batch against a cleared selection gets a quiet 204.</summary>
    private static IReadOnlyList<string> Ids(IReadOnlyList<string>? cardIds) =>
        cardIds ?? Array.Empty<string>();

}
