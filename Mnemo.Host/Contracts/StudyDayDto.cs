namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
/// <param name="DayStartHour">Sent so an open board can roll over on its own.</param>
public sealed record StudyDayDto(int DayStartHour, string Today);
