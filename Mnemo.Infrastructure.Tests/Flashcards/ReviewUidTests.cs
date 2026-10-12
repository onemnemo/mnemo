using System;
using System.Globalization;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class ReviewUidTests
{
    private static readonly DateTimeOffset At = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public void The_encoding_is_frozen()
    {
        // Every stored id depends on these bytes. If this fails, the derivation changed, and so
        // would the id of every review ever written.
        var at = At.AddTicks(1_234_560);
        Assert.Equal("019cbd55263b7dcf82d72005d4a6afc8",
            ReviewUid.For("card-1", at, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied));
        Assert.Equal("019cbd55263b740196217b411330f524",
            ReviewUid.For("card-1", at, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Imported));
        Assert.Equal("019cbd55263b7b66a51f43cdb46db219",
            ReviewUid.For("card-2", at, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied));
    }

    [Fact]
    public void The_layout_is_a_version_seven_uuid_in_lowercase_hex()
    {
        var uid = ReviewUid.For("card-1", At, FlashcardReviewGrade.Again, FlashcardReviewOrigin.Studied);

        Assert.Equal(32, uid.Length);
        Assert.Equal(uid.ToLowerInvariant(), uid);
        Assert.Equal('7', uid[12]);
        Assert.Contains(uid[16], "89ab");

        var millis = long.Parse(uid[..12], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        Assert.Equal(At.ToUnixTimeMilliseconds(), millis);
    }

    [Fact]
    public void The_same_review_gets_the_same_id_whatever_the_offset_it_is_written_in()
    {
        var utc = ReviewUid.For("card-1", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);
        var oslo = ReviewUid.For("card-1", At.ToOffset(TimeSpan.FromHours(2)), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);

        Assert.Equal(utc, oslo);
    }

    [Fact]
    public void Each_input_changes_the_id()
    {
        var baseline = ReviewUid.For("card-1", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);

        Assert.NotEqual(baseline, ReviewUid.For("card-2", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied));
        Assert.NotEqual(baseline, ReviewUid.For("card-1", At.AddTicks(1), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied));
        Assert.NotEqual(baseline, ReviewUid.For("card-1", At, FlashcardReviewGrade.Hard, FlashcardReviewOrigin.Studied));
        Assert.NotEqual(baseline, ReviewUid.For("card-1", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Imported));
    }

    [Fact]
    public void Two_answers_in_the_same_millisecond_share_a_prefix_and_differ_after_it()
    {
        var first = ReviewUid.For("card-1", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);
        var second = ReviewUid.For("card-1", At.AddTicks(500), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);

        Assert.Equal(first[..12], second[..12]);
        Assert.NotEqual(first, second);
    }

    [Fact]
    public void Ids_sort_by_the_time_of_the_answer()
    {
        var earlier = ReviewUid.For("card-9", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);
        var later = ReviewUid.For("card-1", At.AddSeconds(1), FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied);

        Assert.True(string.CompareOrdinal(earlier, later) < 0);
    }
}
