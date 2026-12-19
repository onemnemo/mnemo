using System;

namespace Mnemo.Infrastructure.Services.Packaging;

/// <summary>Not an InvalidDataException because that one tells the user that the file is damaged.</summary>
internal sealed class PackageTooLargeException(string message) : Exception(message);
