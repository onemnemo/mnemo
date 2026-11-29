namespace Mnemo.Core.Services;

public interface IKeybindContributor
{
    void RegisterEphemeralKeybinds(IKeyMap keyMap);
}
