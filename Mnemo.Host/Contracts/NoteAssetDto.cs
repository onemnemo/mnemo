namespace Mnemo.Host.Contracts;

/// <summary>The id an image block stores in its path.</summary>
public sealed record NoteAssetDto(string AssetId, string DisplayName, long SizeBytes);

public sealed record NoteAssetSessionDto(string SessionId);
