using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Runtime.Versioning;

namespace Mnemo.Infrastructure.Modules.Proofing;

// Members follow the COM vtable order, and the ones past the last call the engine makes are left out.

[ComImport]
[Guid("8E018A9D-2415-4677-BF08-794EA61F94BB")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[SupportedOSPlatform("windows")]
internal interface ISpellCheckerFactory
{
    IEnumString SupportedLanguages();

    [PreserveSig]
    int IsSupported([MarshalAs(UnmanagedType.LPWStr)] string languageTag, [MarshalAs(UnmanagedType.Bool)] out bool supported);

    ISpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
}

[ComImport]
[Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[SupportedOSPlatform("windows")]
internal interface ISpellChecker
{
    [return: MarshalAs(UnmanagedType.LPWStr)]
    string LanguageTag();

    IEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);

    IEnumString Suggest([MarshalAs(UnmanagedType.LPWStr)] string word);
}

[ComImport]
[Guid("803E3BD4-2828-4410-8290-418D1D73C762")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[SupportedOSPlatform("windows")]
internal interface IEnumSpellingError
{
    [PreserveSig]
    int Next([MarshalAs(UnmanagedType.Interface)] out ISpellingError? error);
}

[ComImport]
[Guid("B7C82D61-FBE8-4B47-9B27-6C0D2E0DE0A3")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[SupportedOSPlatform("windows")]
internal interface ISpellingError
{
    uint StartIndex();

    uint Length();

    uint CorrectiveAction();

    [return: MarshalAs(UnmanagedType.LPWStr)]
    string Replacement();
}

/// <summary>What the checker says to do about a misspelled range.</summary>
internal static class CorrectiveAction
{
    public const uint None = 0;
    public const uint GetSuggestions = 1;
    public const uint Replace = 2;
    public const uint Delete = 3;
}

[SupportedOSPlatform("windows")]
internal static class SpellCheckerFactoryClass
{
    private static readonly Guid Clsid = new("7AB36653-1796-484B-BDFA-E74F1DB7C1DC");

    /// <summary>Creates the system factory. Throws when the platform has no spell checking service.</summary>
    public static ISpellCheckerFactory Create()
    {
        var type = Type.GetTypeFromCLSID(Clsid, throwOnError: true)!;
        return (ISpellCheckerFactory)Activator.CreateInstance(type)!;
    }
}
