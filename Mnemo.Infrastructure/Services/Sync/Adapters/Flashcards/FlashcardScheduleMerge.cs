using System.Globalization;
using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>Picks one whole schedule. Mixed fields would give a state no review produced.</summary>
internal static class FlashcardScheduleMerge
{
    /// <summary>
    /// The schedule with the later review wins. When the reviews are equal the newer stamp wins. The hold takes the
    /// later value. Reviews from both sides are not replayed but every answer stays in the review history.
    /// </summary>
    public static string Merge(SyncMergeInput input)
    {
        var local = (JsonObject)JsonNode.Parse(input.LocalBody)!;
        var remote = (JsonObject)JsonNode.Parse(input.RemoteBody)!;
        var localNewer = Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0;

        bool localWins;
        var localAt = Instant(local, "lastReviewedAt");
        var remoteAt = Instant(remote, "lastReviewedAt");
        if (Text(local, "lastReviewUid") == Text(remote, "lastReviewUid"))
            localWins = localNewer;
        else if (localAt is { } l && remoteAt is { } r && l != r)
            localWins = l > r;
        else
            localWins = localNewer;

        var result = (JsonObject)(localWins ? local : remote).DeepClone();
        var localBuried = Instant(local, "buriedUntil");
        var remoteBuried = Instant(remote, "buriedUntil");
        if (localBuried is not null || remoteBuried is not null)
        {
            var later = remoteBuried is null || (localBuried is not null && localBuried > remoteBuried) ? local : remote;
            result["buriedUntil"] = later["buriedUntil"]!.DeepClone();
        }
        return JsonMerge.Canonical(result);
    }

    private static string? Text(JsonObject body, string property) => body[property]?.GetValue<string>();

    private static DateTimeOffset? Instant(JsonObject body, string property) =>
        Text(body, property) is { } text
            ? DateTimeOffset.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind)
            : null;
}
