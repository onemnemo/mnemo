using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

/// <param name="Blocked">Entries left in place because another entry owns rows inside their cascade.</param>
public sealed record TrashEmptyResult(int PurgedCount, IReadOnlyList<TrashPurgeResult> Blocked);
