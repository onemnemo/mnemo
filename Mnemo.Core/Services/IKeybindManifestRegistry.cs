using Mnemo.Core.Models.Keybinds;

namespace Mnemo.Core.Services;

public interface IKeybindManifestRegistry
{
    void Register(KeybindActionDefinition definition);
    IReadOnlyList<KeybindActionDefinition> GetAll();
}
