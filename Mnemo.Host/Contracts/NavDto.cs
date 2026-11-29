namespace Mnemo.Host.Contracts;

/// <summary>Labels travel as translation keys so language switches apply live.</summary>
public sealed record NavCategoryDto(string Key, string Namespace, int Order, bool Footer, IReadOnlyList<NavItemDto> Items);

public sealed record NavItemDto(
    string Route,
    string LabelKey,
    string Namespace,
    string Icon,
    int Order,
    IReadOnlyList<string> ChildRoutes);
