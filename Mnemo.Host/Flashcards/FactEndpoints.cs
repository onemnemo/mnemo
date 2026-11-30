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

/// <summary>Nothing here writes a card directly. A save returns the cards the material currently has.</summary>
public static class FactEndpoints
{
    public static void MapFlashcardFacts(this IEndpointRouteBuilder endpoints)
    {
        MapCardTypes(endpoints);
        MapFacts(endpoints);
    }

    private static void MapCardTypes(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/card-types", async (IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var types = await facts.ListCardTypesAsync(cancellationToken).ConfigureAwait(false);
            var summaries = new List<CardTypeSummaryDto>(types.Count);
            foreach (var type in types)
            {
                var count = await facts.CountFactsUsingTypeAsync(type.Id, cancellationToken).ConfigureAwait(false);
                summaries.Add(new CardTypeSummaryDto(CardTypeDto.FromModel(type), count));
            }

            return summaries;
        });

        endpoints.MapGet("/api/card-types/{id}", async (string id, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var type = await facts.GetCardTypeAsync(id, cancellationToken).ConfigureAwait(false);
            return type is null
                ? Results.NotFound(new ErrorDto("unknown_card_type", $"No card type '{id}'."))
                : Results.Ok(CardTypeDto.FromModel(type));
        });

        endpoints.MapPost("/api/card-types", (SaveCardTypeDto body, IFlashcardFactService facts, ILoggerService logger, CancellationToken cancellationToken) =>
            SaveCardTypeAsync(body, body.Id, facts, logger, cancellationToken));

        endpoints.MapPut("/api/card-types/{id}", (string id, SaveCardTypeDto body, IFlashcardFactService facts, ILoggerService logger, CancellationToken cancellationToken) =>
            SaveCardTypeAsync(body, id, facts, logger, cancellationToken));

        // Reports the cost of a save without making it. Only the collection can count it.
        endpoints.MapPost("/api/card-types/{id}/preflight", async (
            string id, SaveCardTypeDto body, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var existing = await facts.GetCardTypeAsync(id, cancellationToken).ConfigureAwait(false);
            if (existing is null)
                return Results.NotFound(new ErrorDto("unknown_card_type", $"No card type '{id}'."));

            var preflight = await facts
                .PreviewCardTypeSaveAsync(BuildCardType(body, id, existing), cancellationToken)
                .ConfigureAwait(false);
            return Results.Ok(CardTypePreflightDto.FromModel(preflight));
        });

        endpoints.MapDelete("/api/card-types/{id}", async (string id, IFlashcardFactService facts, ILoggerService logger, CancellationToken cancellationToken) =>
        {
            try
            {
                var deleted = await facts.DeleteCardTypeAsync(id, cancellationToken).ConfigureAwait(false);
                return deleted
                    ? Results.NoContent()
                    : Results.NotFound(new ErrorDto("unknown_card_type", $"No card type '{id}', or it ships with the app."));
            }
            catch (InvalidOperationException ex)
            {
                logger.Warning("Flashcards", $"Card type '{id}' was not deleted: {ex.Message}");
                return Results.Conflict(new ErrorDto("card_type_in_use", "This card type is still used by some entries."));
            }
        });
    }

    private static async Task<IResult> SaveCardTypeAsync(
        SaveCardTypeDto body,
        string? id,
        IFlashcardFactService facts,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        var name = body.Name?.Trim();
        if (string.IsNullOrEmpty(name))
            return Results.BadRequest(new ErrorDto("invalid_name", "A card type needs a name."));
        if (FlashcardTextValidation.TooLong(name, FlashcardTextLimits.MaxNameLength, "invalid_name", "A card type name", out var nameError))
            return nameError;

        var typeId = string.IsNullOrWhiteSpace(id) ? Guid.NewGuid().ToString("N") : id.Trim();
        var existing = await facts.GetCardTypeAsync(typeId, cancellationToken).ConfigureAwait(false);
        var type = BuildCardType(body, typeId, existing);

        try
        {
            var saved = await facts.SaveCardTypeAsync(type, cancellationToken).ConfigureAwait(false);
            return Results.Ok(CardTypeDto.FromModel(saved));
        }
        catch (ArgumentException ex)
        {
            logger.Warning("Flashcards", $"Card type '{typeId}' was not saved: {ex.Message}");
            return Results.BadRequest(new ErrorDto("invalid_card_type", "The card type could not be saved."));
        }
    }

    /// <summary>Built in status and the generator are never read from the request since a generator change would alter how many cards each fact makes.</summary>
    private static FlashcardCardType BuildCardType(SaveCardTypeDto body, string typeId, FlashcardCardType? existing)
    {
        var fields = (body.Fields ?? Array.Empty<CardTypeFieldDto>()).Select(f => f.ToModel()).ToList();
        var sortFieldId = string.IsNullOrWhiteSpace(body.SortFieldId)
            ? fields.FirstOrDefault()?.Id ?? string.Empty
            : body.SortFieldId.Trim();

        return new FlashcardCardType(
            Id: typeId,
            Name: body.Name?.Trim() ?? string.Empty,
            IsBuiltIn: existing?.IsBuiltIn ?? false,
            Fields: fields,
            SortFieldId: sortFieldId,
            Layouts: (body.Layouts ?? Array.Empty<CardTypeLayoutDto>()).Select(l => l.ToModel()).ToList(),
            Generator: existing?.Generator,
            GenerateFrom: existing?.GenerateFrom);
    }

    private static void MapFacts(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/facts/{id}", async (string id, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var fact = await facts.GetFactAsync(id, cancellationToken).ConfigureAwait(false);
            return fact is null
                ? Results.NotFound(new ErrorDto("unknown_fact", $"No material '{id}'."))
                : Results.Ok(FactDto.FromModel(fact, await facts.GetSyncConflictsAsync(fact.Id, cancellationToken).ConfigureAwait(false)));
        });

        // Someone picked between the two versions of a field that sync kept.
        endpoints.MapDelete("/api/facts/{id}/sync-conflicts/{fieldId}", async (string id, string fieldId, IFlashcardFactService facts, CancellationToken cancellationToken) =>
            await facts.ClearSyncConflictAsync(id, fieldId, cancellationToken).ConfigureAwait(false)
                ? Results.NoContent()
                : Results.NotFound(new ErrorDto("unknown_sync_conflict", $"Material '{id}' has no second version of '{fieldId}'.")));

        endpoints.MapGet("/api/cards/{id}/fact", async (string id, IFlashcardFactService facts, CancellationToken cancellationToken) =>
        {
            var fact = await facts.GetFactForCardAsync(id, cancellationToken).ConfigureAwait(false);
            return fact is null
                ? Results.NotFound(new ErrorDto("unknown_fact", $"Card '{id}' has no material behind it."))
                : Results.Ok(FactDto.FromModel(fact, await facts.GetSyncConflictsAsync(fact.Id, cancellationToken).ConfigureAwait(false)));
        });

        endpoints.MapPost("/api/facts", (
            SaveFactDto body,
            IFlashcardFactService facts,
            IFlashcardLibraryService library,
            ILoggerService logger,
            CancellationToken cancellationToken) => SaveFactAsync(body, body.Id, facts, library, logger, cancellationToken));

        endpoints.MapPut("/api/facts/{id}", (
            string id,
            SaveFactDto body,
            IFlashcardFactService facts,
            IFlashcardLibraryService library,
            ILoggerService logger,
            CancellationToken cancellationToken) => SaveFactAsync(body, id, facts, library, logger, cancellationToken));

        // Deleting material also deletes every card it makes. They restore together as one entry.
        endpoints.MapPost("/api/facts/delete", async (
            FactIdsDto body,
            ITrashService trash,
            CancellationToken cancellationToken) =>
        {
            var requests = (body.FactIds ?? Array.Empty<string>())
                .Where(id => !string.IsNullOrWhiteSpace(id))
                .Select(id => new TrashDeleteRequest(FlashcardFactTrashSource.TrashKind, id))
                .ToArray();
            if (requests.Length == 0)
                return Results.BadRequest(new ErrorDto("no_facts", "Deleting needs at least one piece of material."));

            var action = await trash.DeleteAsync(requests, cancellationToken).ConfigureAwait(false);
            return Results.Ok(TrashActionDto.FromModel(action));
        }).RequireTrash();
    }

    private static async Task<IResult> SaveFactAsync(
        SaveFactDto body,
        string? id,
        IFlashcardFactService facts,
        IFlashcardLibraryService library,
        ILoggerService logger,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(body.DeckId))
            return Results.BadRequest(new ErrorDto("invalid_deck", "Material belongs to a deck."));

        if (body.Values is not null)
        {
            foreach (var (fieldId, value) in body.Values)
            {
                // Occlusion masks are data and need a longer limit than prose.
                var limit = body.TypeId?.Trim() == FlashcardCardType.OcclusionId && fieldId?.Trim() == FlashcardCardType.OcclusionMasksFieldId
                    ? FlashcardOcclusion.MaxFieldLength
                    : FlashcardTextLimits.MaxFieldValueLength;
                if ((value?.Length ?? 0) > limit)
                {
                    return Results.BadRequest(new ErrorDto(
                        "invalid_value",
                        $"A field value must be {limit} characters or fewer."));
                }
            }
        }

        var existing = string.IsNullOrWhiteSpace(id)
            ? null
            : await facts.GetFactAsync(id, cancellationToken).ConfigureAwait(false);
        if (!string.IsNullOrWhiteSpace(id) && existing is null)
            return Results.NotFound(new ErrorDto("unknown_fact", $"No material '{id}'."));

        var deckId = await ResolveDeckAsync(body.DeckId, existing, library, cancellationToken).ConfigureAwait(false);
        if (deckId is null)
            return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{body.DeckId}'."));

        var draft = new FlashcardFactDraft(
            Id: existing?.Id,
            DeckId: deckId,
            TypeId: body.TypeId?.Trim() ?? string.Empty,
            Values: NormalizeValues(body.Values),
            Media: ResolveMedia(body.Media, existing),
            Tags: FlashcardTextValidation.NormalizeTags(body.Tags));

        try
        {
            var saved = await facts.SaveFactAsync(draft, cancellationToken).ConfigureAwait(false);
            return Results.Ok(FactSavedDto.FromModel(saved));
        }
        catch (ArgumentException ex)
        {
            logger.Warning("Flashcards", $"Material was not saved: {ex.Message}");
            return Results.BadRequest(new ErrorDto("invalid_fact", "The entry could not be saved."));
        }
    }

    /// <summary>A missing deck would otherwise surface as a 500.</summary>
    private static async Task<string?> ResolveDeckAsync(
        string requestedDeckId,
        FlashcardFact? existing,
        IFlashcardLibraryService library,
        CancellationToken cancellationToken)
    {
        if (await library.GetDeckAsync(requestedDeckId, cancellationToken).ConfigureAwait(false) is not null)
            return requestedDeckId;

        if (existing is null || string.Equals(existing.DeckId, requestedDeckId, StringComparison.Ordinal))
            return null;

        return await library.GetDeckAsync(existing.DeckId, cancellationToken).ConfigureAwait(false) is null
            ? null
            : existing.DeckId;
    }

    private static IReadOnlyDictionary<string, string> NormalizeValues(IReadOnlyDictionary<string, string>? values)
    {
        if (values is null || values.Count == 0)
            return new Dictionary<string, string>(StringComparer.Ordinal);

        var map = new Dictionary<string, string>(values.Count, StringComparer.Ordinal);
        foreach (var (fieldId, value) in values)
        {
            if (!string.IsNullOrWhiteSpace(fieldId))
                map[fieldId.Trim()] = value ?? string.Empty;
        }

        return map;
    }

    /// <summary>
    /// Existing attachments are reused as they are so one the host cannot serve survives a round trip.
    /// An entry that resolves to neither is dropped and the save still goes through.
    /// </summary>
    private static IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>> ResolveMedia(
        IReadOnlyList<FactMediaInputDto>? media,
        FlashcardFact? existing)
    {
        var resolved = new Dictionary<string, IReadOnlyList<FlashcardAttachment>>(StringComparer.Ordinal);
        if (media is null || media.Count == 0)
            return resolved;

        var carried = (existing?.Media.Values.SelectMany(list => list) ?? Enumerable.Empty<FlashcardAttachment>())
            .GroupBy(a => a.Id, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.First(), StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);

        foreach (var field in media)
        {
            if (string.IsNullOrWhiteSpace(field.FieldId) || field.Attachments is not { Count: > 0 })
                continue;

            var list = new List<FlashcardAttachment>(field.Attachments.Count);
            foreach (var input in field.Attachments)
            {
                var attachment = Resolve(input, carried);
                // A duplicate id would count one attachment twice against the cap.
                if (attachment is null || !seen.Add(attachment.Id))
                    continue;
                if (list.Count >= IFlashcardCardService.MaxAttachmentsPerSide)
                    break;
                list.Add(attachment);
            }

            if (list.Count > 0)
                resolved[field.FieldId.Trim()] = list;
        }

        return resolved;
    }

    private static FlashcardAttachment? Resolve(
        CardAttachmentInputDto input,
        IReadOnlyDictionary<string, FlashcardAttachment> carried)
    {
        if (!string.IsNullOrEmpty(input.Id) && carried.TryGetValue(input.Id, out var existing))
            return existing with { Caption = input.Caption };

        if (FlashcardAssetStore.ResolvePath(input.AssetId) is not { } path || !File.Exists(path))
            return null;

        var assetId = input.AssetId!;
        return new FlashcardAttachment(
            Id: Guid.NewGuid().ToString("N"),
            // The stored side is a placeholder that the materializer rewrites per card.
            Side: FlashcardAttachment.FrontSide,
            FilePath: path,
            DisplayName: string.IsNullOrWhiteSpace(input.DisplayName) ? assetId : input.DisplayName,
            SizeBytes: new FileInfo(path).Length,
            Caption: input.Caption);
    }

}
