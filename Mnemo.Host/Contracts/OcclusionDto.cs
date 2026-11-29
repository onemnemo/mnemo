using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record OcclusionMaskDto(
    string Id,
    string Shape,
    double X,
    double Y,
    double W,
    double H,
    IReadOnlyList<IReadOnlyList<double>>? Points,
    string? Label,
    string? Group,
    int Order)
{
    public static OcclusionMaskDto FromModel(OcclusionMask mask) => new(
        mask.Id,
        mask.Shape,
        mask.X,
        mask.Y,
        mask.W,
        mask.H,
        mask.Points?.Select(p => (IReadOnlyList<double>)[p[0], p[1]]).ToList(),
        mask.Label,
        mask.Group,
        mask.Order);
}

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <param name="ImageAssetId">Null when the image file is not served.</param>
public sealed record OcclusionDto(
    string Mode,
    IReadOnlyList<OcclusionMaskDto> Masks,
    IReadOnlyList<string> AskedIds,
    string Back,
    string? ImageAssetId);
