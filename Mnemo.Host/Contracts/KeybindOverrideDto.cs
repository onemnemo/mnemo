using System.Collections.Generic;

namespace Mnemo.Host.Contracts;

/// <param name="Enabled">False disables the action without unbinding it.</param>
/// <param name="Bindings">An empty list unbinds the action.</param>
public sealed record KeybindOverrideDto(bool Enabled, IReadOnlyList<KeybindBindingDto>? Bindings);
