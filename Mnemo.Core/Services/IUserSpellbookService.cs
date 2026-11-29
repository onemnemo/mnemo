namespace Mnemo.Core.Services;

public interface IUserSpellbookService
{
    Task<IReadOnlySet<string>> GetWordsAsync(string languageCode, CancellationToken cancellationToken);
    Task AddWordAsync(string languageCode, string word, CancellationToken cancellationToken);
}
