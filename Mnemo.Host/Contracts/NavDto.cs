namespace Mnemo.Host.Contracts;

/// <summary>
/// One sidebar category for the SPA. Labels travel as translation keys (namespace
/// <see cref="Namespace"/>); the SPA localizes them so language switches apply live.
/// </summary>
public sealed record NavCategoryDto(string Key, string Namespace, int Order, bool Footer, IReadOnlyList<NavItemDto> Items);

/// <summary>
/// One sidebar item. <see cref="Icon"/> is the SPA icon id (e.g. <c>sidebar/overview</c>).
/// The SPA renders items where <see cref="Visible"/> is true.
/// </summary>
public sealed record NavItemDto(
    string Route,
    string LabelKey,
    string Namespace,
    string Icon,
    int Order,
    IReadOnlyList<string> ChildRoutes,
    bool Visible);
