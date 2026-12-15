using System;
using System.Collections.Generic;
using System.Globalization;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

/// <summary>Frozen scheduler outputs. A change here without a scheduler version bump is a silent behaviour change.</summary>
public sealed class FsrsSchedulerGoldenTests
{
    private static readonly DateTimeOffset Start = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Theory]
    [MemberData(nameof(Expected))]
    public void A_grade_sequence_always_produces_the_same_schedule(string grades, string expected)
    {
        Assert.Equal(expected, Run(grades));
    }

    public static IEnumerable<object[]> Expected()
    {
        yield return new object[] { "GGG",
            string.Join("\n",
            "G:1:2.3065:2.1181:0:1:0:2026-03-05T09:31:00.0000000+00:00",
            "G:1:2.3065:2.1112:1:2:0:2026-03-05T09:41:00.0000000+00:00",
            "G:2:2.3065:2.1043:0:3:0:2026-03-07T04:00:00.0000000+00:00") };
        yield return new object[] { "AGE",
            string.Join("\n",
            "A:1:0.2120:6.4133:0:1:0:2026-03-05T09:31:00.0000000+00:00",
            "G:1:0.2467:6.4021:1:2:0:2026-03-05T09:41:00.0000000+00:00",
            "E:2:0.4889:5.1851:0:3:0:2026-03-06T04:00:00.0000000+00:00") };
        yield return new object[] { "EGGAG",
            string.Join("\n",
            "E:2:8.2956:1.0000:0:1:0:2026-03-13T04:00:00.0000000+00:00",
            "G:2:38.2686:1.0000:0:2:0:2026-04-20T04:00:00.0000000+00:00",
            "G:2:150.0454:1.0000:0:3:0:2026-09-17T04:00:00.0000000+00:00",
            "A:3:4.7932:7.0270:0:4:1:2026-09-17T04:10:00.0000000+00:00",
            "G:2:4.7932:7.0152:0:5:1:2026-09-22T04:00:00.0000000+00:00") };
        yield return new object[] { "HGGGHA",
            string.Join("\n",
            "H:1:1.2931:5.1122:0:1:0:2026-03-05T09:31:00.0000000+00:00",
            "G:1:1.3359:5.1023:1:2:0:2026-03-05T09:41:00.0000000+00:00",
            "G:2:1.3772:5.0924:0:3:0:2026-03-06T04:00:00.0000000+00:00",
            "G:2:1.4169:5.0825:0:4:0:2026-03-07T04:00:00.0000000+00:00",
            "H:2:3.3957:6.7208:0:5:0:2026-03-10T04:00:00.0000000+00:00",
            "A:3:0.7305:8.9074:0:6:1:2026-03-10T04:10:00.0000000+00:00") };
    }

    [Fact]
    public void The_vectors_are_pinned_to_scheduler_version_one()
    {
        Assert.Equal(1, FsrsScheduler.SchedulerVersion);
    }

    private static string Run(string grades)
    {
        var time = new TestTimeProvider(Start, null);
        var scheduler = new FsrsScheduler(new FlashcardClock(time));
        var preset = FlashcardPreset.CreateStandard(Start);
        var schedule = FlashcardSchedule.NewFor("c", Start);
        var lines = new List<string>();
        foreach (var letter in grades)
        {
            var grade = letter switch
            {
                'A' => FlashcardReviewGrade.Again,
                'H' => FlashcardReviewGrade.Hard,
                'G' => FlashcardReviewGrade.Good,
                _ => FlashcardReviewGrade.Easy,
            };
            // Each answer is given when the previous one came due.
            var at = schedule.DueDate > time.GetUtcNow() ? schedule.DueDate : time.GetUtcNow();
            time.Advance(at - time.GetUtcNow());
            schedule = scheduler.ApplyGrade(schedule, grade, at, preset);
            lines.Add(string.Create(CultureInfo.InvariantCulture,
                $"{letter}:{(int)schedule.FsrsState}:{schedule.Stability:F4}:{schedule.Difficulty:F4}:{schedule.LearningStepIndex}:{schedule.Reps}:{schedule.Lapses}:{schedule.DueDate:O}"));
        }

        return string.Join("\n", lines);
    }
}
