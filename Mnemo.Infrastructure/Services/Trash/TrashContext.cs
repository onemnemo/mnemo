using System;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Trash;

internal sealed record TrashContext(
    ITrashStore Store,
    TrashSourceRegistry Sources,
    ILoggerService Logger,
    TimeProvider Time,
    ITrashMaintenance Maintenance);
