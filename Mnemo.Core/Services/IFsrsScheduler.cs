using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>It is the only scheduling seam.</summary>
public interface IFsrsScheduler
{
    FlashcardSchedule ApplyGrade(FlashcardSchedule current, FlashcardReviewGrade grade, DateTimeOffset reviewedAt, FlashcardPreset preset);

    string DescribeInterval(FlashcardSchedule current, FlashcardReviewGrade grade, DateTimeOffset now, FlashcardPreset preset);

    /// <summary>Log reviews with this value so they match what the scheduler graded.</summary>
    double ElapsedDays(FlashcardSchedule current, DateTimeOffset now);

    /// <summary>It inverts the interval the scheduler gives a review card.</summary>
    double StabilityForInterval(double intervalDays, FlashcardPreset preset);
}
