using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

/// <summary>
/// The files of an import batch that failed. The client receives each failure as a translation key
/// with the file name as a parameter. The English detail stays in <see cref="Log"/>.
/// </summary>
internal sealed class ImportErrors
{
    private readonly List<TransferWarningDto> _wire = new();
    private readonly List<string> _log = new();

    public IReadOnlyList<TransferWarningDto> Wire => _wire;

    public IReadOnlyList<string> Log => _log;

    public void Add(string key, string? fileName, string logText)
    {
        var parameters = new Dictionary<string, string>(StringComparer.Ordinal);
        if (fileName is not null)
            parameters["fileName"] = fileName;
        _wire.Add(new TransferWarningDto(key, parameters));
        _log.Add(fileName is null ? logText : $"\"{fileName}\": {logText}");
    }
}
