using System;
using System.Globalization;
using Mnemo.Core.Identity;
using Mnemo.Core.Models.Flashcards;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Flashcards;

public sealed class ReviewEventUidTests
{
    private static readonly DateTimeOffset At = new(2026, 3, 5, 9, 30, 0, TimeSpan.Zero);

    [Fact]
    public void The_encoding_is_frozen()
    {
        // A failure here means the derivation changed and every stored id with it.
        var at = At.AddTicks(1_234_560);
        Assert.Equal("019cbd55263b714c88838613b44b3fe6", ReviewEventUid.For("card-1", at, FlashcardReviewEventKind.Reset));
        Assert.Equal("019cbd55263b73f3b058fff3007652e1", ReviewEventUid.For("card-1", at, FlashcardReviewEventKind.SetDue));
        Assert.Equal("019cbd55263b7526b8ca07b2c6506f60", ReviewEventUid.For("card-2", at, FlashcardReviewEventKind.Reset));
    }

    [Fact]
    public void The_layout_is_a_version_seven_uuid_in_lowercase_hex()
    {
        var uid = ReviewEventUid.For("card-1", At, FlashcardReviewEventKind.Reset);

        Assert.Equal(32, uid.Length);
        Assert.Equal(uid.ToLowerInvariant(), uid);
        Assert.Equal('7', uid[12]);
        Assert.Contains(uid[16], "89ab");
        Assert.Equal(At.ToUnixTimeMilliseconds(), long.Parse(uid[..12], NumberStyles.HexNumber, CultureInfo.InvariantCulture));
    }

    [Fact]
    public void The_offset_a_time_is_written_in_makes_no_difference()
    {
        Assert.Equal(
            ReviewEventUid.For("card-1", At, FlashcardReviewEventKind.Reset),
            ReviewEventUid.For("card-1", At.ToOffset(TimeSpan.FromHours(2)), FlashcardReviewEventKind.Reset));
    }

    [Fact]
    public void Card_time_and_kind_each_change_the_id_and_an_answer_never_shares_it()
    {
        var ids = new[]
        {
            ReviewEventUid.For("card-1", At, FlashcardReviewEventKind.Reset),
            ReviewEventUid.For("card-2", At, FlashcardReviewEventKind.Reset),
            ReviewEventUid.For("card-1", At.AddTicks(1), FlashcardReviewEventKind.Reset),
            ReviewEventUid.For("card-1", At, FlashcardReviewEventKind.SetDue),
            ReviewUid.For("card-1", At, FlashcardReviewGrade.Good, FlashcardReviewOrigin.Studied),
        };

        Assert.Equal(ids.Length, new System.Collections.Generic.HashSet<string>(ids).Count);
    }
}
