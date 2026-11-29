namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardFsrsParameters(
    double DesiredRetention,
    double[] Weights)
{
    /// <summary>Changing these changes scheduling for every card without stored weights.</summary>
    public static FlashcardFsrsParameters Default { get; } = new(
        0.9d,
        new[]
        {
            0.2120, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194,
            0.0010, 1.8722, 0.1666, 0.7960, 1.4835, 0.0614, 0.2629,
            1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542
        });
}
