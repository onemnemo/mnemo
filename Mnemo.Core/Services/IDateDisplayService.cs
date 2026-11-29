using System;

namespace Mnemo.Core.Services;

public interface IDateDisplayService
{
    /// <summary>Relative under 7 days and a culture-native short date beyond.</summary>
    string FormatSmart(DateTime timestamp);

    string FormatRelative(DateTime timestamp);

    string FormatAbsolute(DateTime timestamp);

    string FormatDayHeading(DateTime timestamp);
}
