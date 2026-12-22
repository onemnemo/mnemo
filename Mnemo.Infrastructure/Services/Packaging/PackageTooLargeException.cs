using System;

namespace Mnemo.Infrastructure.Services.Packaging;

/// <summary>Kept apart from InvalidDataException, which tells the user that the file is damaged.</summary>
internal sealed class PackageTooLargeException(string message) : Exception(message);
