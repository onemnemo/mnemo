namespace Mnemo.Host.Contracts;

public sealed record PackageUploadDto(string UploadId, string FileName, long SizeBytes);
