using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Optimizer;

namespace Mnemo.Host.Flashcards;

/// <remarks>
/// The preset service validates nothing and its store upserts. Every guard lives here.
/// An unknown id would otherwise insert a new preset. A client chosen id could overwrite another.
/// </remarks>
public static class PresetEndpoints
{
    // Nothing downstream enforces these bounds. A bad value would change scheduling for every bound deck.
    private const int MaxNewPerDay = 999;
    private const int MaxReviewsPerDay = 9999;
    private const double MinRetention = 0.80;
    private const double MaxRetention = 0.97;
    private const int MaxLearningSteps = 5;

    /// <summary>A higher value is refused here rather than silently clamped on save.</summary>
    private const int MaxLeechThreshold = FlashcardPreset.MaxLeechThreshold;

    /// <summary>The scheduler adds steps without checks. A larger step would push a card out of reach.</summary>
    private const int MaxStepMinutes = 525_600;

    public static void MapFlashcardPresets(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/presets", ListAsync);
        endpoints.MapPost("/api/presets", CreateAsync);
        endpoints.MapPut("/api/presets/{presetId}", UpdateAsync);
        endpoints.MapDelete("/api/presets/{presetId}", DeleteAsync);
        endpoints.MapPost("/api/presets/{presetId}/optimize", OptimizeAsync);
        endpoints.MapPut("/api/presets/{presetId}/weights", SaveWeightsAsync);
        endpoints.MapPost("/api/decks/{deckId}/preset", AssignAsync);
    }

    /// <summary>Seeds Standard first because an empty sidebar would read as a failure.</summary>
    private static async Task<IResult> ListAsync(
        IFlashcardPresetService presets,
        CancellationToken cancellationToken)
    {
        await presets.GetOrCreateStandardAsync(cancellationToken).ConfigureAwait(false);
        var all = await presets.ListPresetsAsync(cancellationToken).ConfigureAwait(false);

        var dtos = new List<PresetDto>(all.Count);
        foreach (var preset in all)
        {
            var count = await presets.CountDecksUsingAsync(preset.Id, cancellationToken).ConfigureAwait(false);
            dtos.Add(PresetDto.FromModel(preset, count));
        }

        return Results.Ok(dtos);
    }

    private static async Task<IResult> CreateAsync(
        SavePresetDto body,
        IFlashcardPresetService presets,
        FlashcardClock clock,
        CancellationToken cancellationToken)
    {
        if (Validate(body, out var name, out var autoReveal, out var leechAction, out var error))
            return error;

        // Seeded from Standard so fields without an editor start from a valid value.
        var standard = FlashcardPreset.CreateStandard(clock.Now);
        var created = await presets.SavePresetAsync(
            standard with
            {
                Id = Guid.NewGuid().ToString("N"),
                Name = name,
                NewPerDay = body.NewPerDay,
                MaxReviewsPerDay = body.MaxReviewsPerDay,
                DesiredRetention = body.DesiredRetention,
                LearningSteps = body.LearningSteps,
                ShuffleOrder = body.ShuffleOrder,
                BuryRelated = body.BuryRelated,
                AutoReveal = autoReveal,
                NextDayStartsAtHour = body.NextDayStartsAtHour ?? standard.NextDayStartsAtHour,
                LeechThreshold = body.LeechThreshold ?? standard.LeechThreshold,
                LeechAction = leechAction ?? standard.LeechAction,
                CreatedAt = default,
            },
            cancellationToken).ConfigureAwait(false);

        return Results.Ok(PresetDto.FromModel(created, deckCount: 0));
    }

    private static async Task<IResult> UpdateAsync(
        string presetId,
        SavePresetDto body,
        IFlashcardPresetService presets,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(presetId))
            return Results.BadRequest(new ErrorDto("preset_required", "A preset must be named."));

        if (Validate(body, out var name, out var autoReveal, out var leechAction, out var error))
            return error;

        var stored = await presets.GetPresetAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (stored is null)
            return Results.NotFound(new ErrorDto("unknown_preset", $"No preset '{presetId}'."));

        // Keeps the stored fields this DTO does not send.
        var saved = await presets.SavePresetAsync(
            stored with
            {
                Name = name,
                NewPerDay = body.NewPerDay,
                MaxReviewsPerDay = body.MaxReviewsPerDay,
                DesiredRetention = body.DesiredRetention,
                LearningSteps = body.LearningSteps,
                ShuffleOrder = body.ShuffleOrder,
                BuryRelated = body.BuryRelated,
                AutoReveal = autoReveal,
                NextDayStartsAtHour = body.NextDayStartsAtHour ?? stored.NextDayStartsAtHour,
                LeechThreshold = body.LeechThreshold ?? stored.LeechThreshold,
                LeechAction = leechAction ?? stored.LeechAction,
            },
            cancellationToken).ConfigureAwait(false);

        var count = await presets.CountDecksUsingAsync(presetId, cancellationToken).ConfigureAwait(false);
        return Results.Ok(PresetDto.FromModel(saved, count));
    }

    /// <summary>Standard is refused outright because it would be re-seeded under the same id after deletion.</summary>
    private static async Task<IResult> DeleteAsync(
        string presetId,
        IFlashcardPresetService presets,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(presetId))
            return Results.BadRequest(new ErrorDto("preset_required", "A preset must be named."));

        if (string.Equals(presetId, FlashcardPreset.StandardPresetId, StringComparison.Ordinal))
            return Results.Json(
                new ErrorDto("preset_protected", "The Standard preset cannot be deleted."),
                statusCode: StatusCodes.Status409Conflict);

        var stored = await presets.GetPresetAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (stored is null)
            return Results.NotFound(new ErrorDto("unknown_preset", $"No preset '{presetId}'."));

        var count = await presets.CountDecksUsingAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (count > 0)
            return Results.Json(
                new ErrorDto("preset_in_use", "This preset is still used by one or more decks."),
                statusCode: StatusCodes.Status409Conflict);

        // The service counts again before deleting. A deck bound in between is still refused.
        var deleted = await presets.DeletePresetAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (!deleted)
            return Results.Json(
                new ErrorDto("preset_in_use", "This preset is still used by one or more decks."),
                statusCode: StatusCodes.Status409Conflict);

        return Results.NoContent();
    }

    /// <summary>Stores nothing. The fit is CPU bound and takes seconds on a large collection.</summary>
    private static async Task<IResult> OptimizeAsync(
        string presetId,
        IFlashcardOptimizerService optimizer,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(presetId))
            return Results.BadRequest(new ErrorDto("preset_required", "A preset must be named."));

        var result = await optimizer.OptimizePresetAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (result is null)
            return Results.NotFound(new ErrorDto("unknown_preset", $"No preset '{presetId}'."));

        return Results.Ok(OptimizeWeightsDto.FromModel(result));
    }

    /// <summary>The preset service checks the vector again because other callers exist.</summary>
    private static async Task<IResult> SaveWeightsAsync(
        string presetId,
        SaveWeightsDto body,
        IFlashcardPresetService presets,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(presetId))
            return Results.BadRequest(new ErrorDto("preset_required", "A preset must be named."));

        if (!FsrsWeightRules.TryValidate(body.Weights, out var weightError))
            return Results.BadRequest(new ErrorDto("invalid_weights", weightError!));

        var stored = await presets.GetPresetAsync(presetId, cancellationToken).ConfigureAwait(false);
        if (stored is null)
            return Results.NotFound(new ErrorDto("unknown_preset", $"No preset '{presetId}'."));

        var saved = await presets.SavePresetAsync(
            stored with { Weights = body.Weights }, cancellationToken).ConfigureAwait(false);

        var count = await presets.CountDecksUsingAsync(presetId, cancellationToken).ConfigureAwait(false);
        return Results.Ok(PresetDto.FromModel(saved, count));
    }

    /// <summary>An unknown deck is a silent no-op in the repository and an unknown preset shows as an opaque 500.</summary>
    private static async Task<IResult> AssignAsync(
        string deckId,
        AssignPresetDto body,
        IFlashcardLibraryService library,
        IFlashcardPresetService presets,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(deckId))
            return Results.BadRequest(new ErrorDto("deck_required", "A preset binding must name a deck."));

        if (string.IsNullOrWhiteSpace(body.PresetId))
            return Results.BadRequest(new ErrorDto("preset_required", "A preset binding must name a preset."));

        var deck = await library.GetDeckAsync(deckId, cancellationToken).ConfigureAwait(false);
        if (deck is null)
            return Results.NotFound(new ErrorDto("unknown_deck", $"No deck '{deckId}'."));

        var preset = await presets.GetPresetAsync(body.PresetId, cancellationToken).ConfigureAwait(false);
        if (preset is null)
            return Results.NotFound(new ErrorDto("unknown_preset", $"No preset '{body.PresetId}'."));

        await presets.AssignDeckPresetAsync(deckId, body.PresetId, cancellationToken).ConfigureAwait(false);
        return Results.NoContent();
    }

    private static bool Validate(
        SavePresetDto body,
        out string name,
        out FlashcardAutoReveal autoReveal,
        out FlashcardLeechAction? leechAction,
        out IResult error)
    {
        autoReveal = FlashcardAutoReveal.Off;
        leechAction = null;
        name = body.Name?.Trim() ?? string.Empty;

        if (name.Length == 0)
        {
            error = Results.BadRequest(new ErrorDto("invalid_name", "A preset name is required."));
            return true;
        }

        if (FlashcardTextValidation.TooLong(name, FlashcardTextLimits.MaxNameLength, "invalid_name", "A preset name", out error))
            return true;

        if (body.NewPerDay < 0 || body.NewPerDay > MaxNewPerDay)
        {
            error = Results.BadRequest(new ErrorDto("invalid_limit", $"New cards per day must be between 0 and {MaxNewPerDay}."));
            return true;
        }

        if (body.MaxReviewsPerDay < 0 || body.MaxReviewsPerDay > MaxReviewsPerDay)
        {
            error = Results.BadRequest(new ErrorDto("invalid_limit", $"Maximum reviews per day must be between 0 and {MaxReviewsPerDay}."));
            return true;
        }

        if (double.IsNaN(body.DesiredRetention) || body.DesiredRetention < MinRetention || body.DesiredRetention > MaxRetention)
        {
            error = Results.BadRequest(new ErrorDto("invalid_retention", $"Desired retention must be between {MinRetention:P0} and {MaxRetention:P0}."));
            return true;
        }

        var steps = body.LearningSteps;
        if (steps is null || steps.Count == 0 || steps.Count > MaxLearningSteps
            || steps.Any(s => s <= 0 || s > MaxStepMinutes))
        {
            error = Results.BadRequest(new ErrorDto("invalid_steps", $"Learning steps must be 1 to {MaxLearningSteps} minute counts between 1 and {MaxStepMinutes}."));
            return true;
        }

        if (!FlashcardWire.TryParseAutoReveal(body.AutoReveal, out autoReveal))
        {
            error = Results.BadRequest(new ErrorDto("invalid_auto_reveal", $"Unknown auto-reveal '{body.AutoReveal}'."));
            return true;
        }

        if (body.NextDayStartsAtHour is { } hour && (hour < 0 || hour > 23))
        {
            error = Results.BadRequest(new ErrorDto("invalid_day_start", "The next day must start at an hour between 0 and 23."));
            return true;
        }

        if (body.LeechThreshold is { } lapses && (lapses < 1 || lapses > MaxLeechThreshold))
        {
            error = Results.BadRequest(new ErrorDto("invalid_leech_threshold", $"The lapse limit must be between 1 and {MaxLeechThreshold}."));
            return true;
        }

        if (body.LeechAction is not null)
        {
            if (!FlashcardWire.TryParseLeechAction(body.LeechAction, out var parsed))
            {
                error = Results.BadRequest(new ErrorDto("invalid_leech_action", $"Unknown leech action '{body.LeechAction}'."));
                return true;
            }
            leechAction = parsed;
        }

        error = Results.Empty;
        return false;
    }
}
