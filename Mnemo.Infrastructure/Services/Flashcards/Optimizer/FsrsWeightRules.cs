using System;
using System.Collections.Generic;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Optimizer;

/// <summary>The scheduler's clamp passes NaN. A stored NaN resets a card's memory state.</summary>
public static class FsrsWeightRules
{
    public const int Fsrs6Count = 21;

    public const int Fsrs5Count = 19;

    // FSRS-5 had no short term damping or fixed decay. Padding fills these in.
    private const double Fsrs5ShortTermDamping = 0.0d;
    private const double Fsrs5Decay = 0.5d;

    private static readonly double[] LowerBounds =
    {
        0.001d, 0.001d, 0.001d, 0.001d, 1.0d, 0.001d, 0.001d,
        0.001d, 0.0d, 0.0d, 0.001d, 0.001d, 0.001d, 0.001d,
        0.0d, 0.0d, 1.0d, 0.0d, 0.0d, 0.0d, 0.1d
    };

    private static readonly double[] UpperBounds =
    {
        100.0d, 100.0d, 100.0d, 100.0d, 10.0d, 4.0d, 4.0d,
        0.75d, 4.5d, 0.8d, 3.5d, 5.0d, 0.25d, 0.9d,
        4.0d, 1.0d, 6.0d, 2.0d, 2.0d, 0.8d, 0.8d
    };

    /// <summary>An FSRS-5 vector is padded with the parameters that model pinned.</summary>
    public static double[] Resolve(FlashcardPreset preset)
    {
        ArgumentNullException.ThrowIfNull(preset);

        if (preset.Weights is not { } weights)
            return FlashcardFsrsParameters.Default.Weights;

        var resolved = Expand(weights);

        // Decay is a divisor so zero would take the forgetting curve to infinity.
        resolved[20] = Math.Min(UpperBounds[20], Math.Max(LowerBounds[20], resolved[20]));
        return resolved;
    }

    public static double LowerBound(int index) => LowerBounds[index];

    public static double UpperBound(int index) => UpperBounds[index];

    /// <summary>A 19-slot vector is padded to 21 before the check because the scheduler reads it that way. Null means the defaults.</summary>
    public static bool TryValidate(IReadOnlyList<double>? weights, out string? error)
    {
        if (weights is null)
        {
            error = null;
            return true;
        }

        if (weights.Count is not (Fsrs5Count or Fsrs6Count))
        {
            error = string.Create(CultureInfo.InvariantCulture,
                $"FSRS weights must hold {Fsrs5Count} or {Fsrs6Count} values, but this vector has {weights.Count}.");
            return false;
        }

        var expanded = Expand(weights);
        for (var i = 0; i < Fsrs6Count; i++)
        {
            var value = expanded[i];
            if (!double.IsFinite(value))
            {
                error = string.Create(CultureInfo.InvariantCulture, $"FSRS weight w{i} is not a finite number.");
                return false;
            }

            if (value < LowerBounds[i] || value > UpperBounds[i])
            {
                error = string.Create(CultureInfo.InvariantCulture,
                    $"FSRS weight w{i} must be between {LowerBounds[i]} and {UpperBounds[i]}, but it is {value}.");
                return false;
            }
        }

        error = null;
        return true;
    }

    public static double[] Expand(IReadOnlyList<double> weights)
    {
        ArgumentNullException.ThrowIfNull(weights);

        if (weights.Count == Fsrs6Count)
        {
            var copy = new double[Fsrs6Count];
            for (var i = 0; i < Fsrs6Count; i++)
                copy[i] = weights[i];
            return copy;
        }

        if (weights.Count != Fsrs5Count)
        {
            throw new ArgumentException(
                $"FSRS weights must hold {Fsrs5Count} or {Fsrs6Count} values, but this vector has {weights.Count}.",
                nameof(weights));
        }

        var padded = new double[Fsrs6Count];
        for (var i = 0; i < Fsrs5Count; i++)
            padded[i] = weights[i];
        padded[19] = Fsrs5ShortTermDamping;
        padded[20] = Fsrs5Decay;
        return padded;
    }

    /// <summary>A non-finite slot takes the published default because neither bound is a better value.</summary>
    public static double[] Clip(IReadOnlyList<double> weights)
    {
        var expanded = Expand(weights);
        var defaults = FlashcardFsrsParameters.Default.Weights;
        for (var i = 0; i < Fsrs6Count; i++)
        {
            var value = double.IsFinite(expanded[i]) ? expanded[i] : defaults[i];
            expanded[i] = Math.Min(UpperBounds[i], Math.Max(LowerBounds[i], value));
        }
        return expanded;
    }

    public static double[] Defaults() => Expand(FlashcardFsrsParameters.Default.Weights);
}
