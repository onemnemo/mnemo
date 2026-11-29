using System;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Tests.Flashcards;

internal static class FsrsReferenceOracle
{
    public static double Decay(double[] w) => -w[20];

    public static double Factor(double[] w) => Math.Pow(0.9d, 1d / Decay(w)) - 1d;

    public static double Retrievability(double elapsedDays, double stability, double[] w) =>
        Math.Pow(1d + Factor(w) * elapsedDays / stability, Decay(w));

    public static int NextInterval(double stability, double desiredRetention, double[] w)
    {
        var interval = stability / Factor(w) * (Math.Pow(desiredRetention, 1d / Decay(w)) - 1d);
        return Math.Max(1, (int)Math.Round(interval, MidpointRounding.AwayFromZero));
    }

    public static double InitialStability(int grade, double[] w) => w[grade - 1];

    public static double InitialDifficulty(int grade, double[] w) =>
        Clamp(RawInitialDifficulty(grade, w), 1d, 10d);

    /// <summary>Unclamped because mean reversion targets the raw D_0(Easy), which the FSRS-6 defaults put below 1.</summary>
    public static double RawInitialDifficulty(int grade, double[] w) =>
        w[4] - Math.Exp(w[5] * (grade - 1)) + 1d;

    public static double NextDifficulty(double difficulty, int grade, double[] w)
    {
        var delta = -w[6] * (grade - 3);
        var damped = difficulty + delta * (10d - difficulty) / 9d;
        var reverted = w[7] * RawInitialDifficulty(4, w) + (1d - w[7]) * damped;
        return Clamp(reverted, 1d, 10d);
    }

    public static double ShortTermStability(double stability, int grade, double[] w)
    {
        var increase = Math.Exp(w[17] * (grade - 3 + w[18])) * Math.Pow(stability, -w[19]);
        if (grade >= 2)
            increase = Math.Max(increase, 1d);
        return stability * increase;
    }

    public static double RecallStability(double difficulty, double stability, double retrievability, int grade, double[] w)
    {
        var hardPenalty = grade == 2 ? w[15] : 1d;
        var easyBonus = grade == 4 ? w[16] : 1d;
        return stability * (
            Math.Exp(w[8]) *
            (11d - difficulty) *
            Math.Pow(stability, -w[9]) *
            (Math.Exp((1d - retrievability) * w[10]) - 1d) *
            hardPenalty * easyBonus + 1d);
    }

    public static double ForgetStability(double difficulty, double stability, double retrievability, double[] w) =>
        Math.Min(ForgetStabilityUncapped(difficulty, stability, retrievability, w), PostLapseCap(stability, w));

    public static double ForgetStabilityUncapped(double difficulty, double stability, double retrievability, double[] w) =>
        w[11]
        * Math.Pow(difficulty, -w[12])
        * (Math.Pow(stability + 1d, w[13]) - 1d)
        * Math.Exp(w[14] * (1d - retrievability));

    public static double PostLapseCap(double stability, double[] w) => stability / Math.Exp(w[17] * w[18]);

    public static double[] DefaultWeights => FlashcardFsrsParameters.Default.Weights;

    public static double[] Fsrs5Defaults { get; } =
    {
        0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604,
        0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
        2.2698, 0.2315, 2.9898, 0.51655, 0.6621, 0.0, 0.5
    };

    private static double Clamp(double value, double min, double max) => Math.Min(max, Math.Max(min, value));
}
