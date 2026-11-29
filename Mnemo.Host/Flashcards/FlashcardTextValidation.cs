using Microsoft.AspNetCore.Http;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Flashcards;

/// <summary>Tags are never rejected. They are trimmed and capped and an empty tag is dropped.</summary>
internal static class FlashcardTextValidation
{
    public static bool TooLong(string value, int maxLength, string code, string field, out IResult error)
    {
        if (value.Length <= maxLength)
        {
            error = Results.Empty;
            return false;
        }

        error = Results.BadRequest(new ErrorDto(code, $"{field} must be {maxLength} characters or fewer."));
        return true;
    }

    public static IReadOnlyList<string> NormalizeTags(IReadOnlyList<string>? tags) =>
        tags is null
            ? Array.Empty<string>()
            : tags
                .Select(t => t?.Trim() ?? string.Empty)
                .Where(t => t.Length > 0)
                .Select(t => t.Length > FlashcardTextLimits.MaxTagLength ? t[..FlashcardTextLimits.MaxTagLength] : t)
                .ToArray();
}
