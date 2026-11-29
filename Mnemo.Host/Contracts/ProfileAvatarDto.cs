namespace Mnemo.Host.Contracts;

/// <summary>An uploaded avatar. The profile picture setting stores its id and the serve route reads it back.</summary>
public sealed record ProfileAvatarDto(string AssetId);
