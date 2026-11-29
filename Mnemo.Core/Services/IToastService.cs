using System;
using System.Collections.Generic;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface IToastService
{
    /// <summary>A zero duration keeps the toast until dismissed.</summary>
    void SpawnToast(ToastType toastType, TimeSpan duration, string title, string description, ToastActionSpec? actions = null);

    void SpawnToast(ToastType toastType, double durationSeconds, string title, string description, ToastActionSpec? actions = null) =>
        SpawnToast(toastType, TimeSpan.FromSeconds(durationSeconds), title, description, actions);

    IReadOnlyList<NotificationHistoryEntry> GetRecentNotifications(int maxCount);

    event EventHandler? NotificationHistoryChanged;
}
