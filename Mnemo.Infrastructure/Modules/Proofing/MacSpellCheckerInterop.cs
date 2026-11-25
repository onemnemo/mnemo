using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace Mnemo.Infrastructure.Modules.Proofing;

/// <summary>The three questions the engine asks the macOS spell checker. Callers serialize every call.</summary>
internal interface INativeSpellChecker
{
    /// <summary>The checker's own language names, such as <c>en_US</c>.</summary>
    IReadOnlyList<string> AvailableLanguages();

    bool IsMisspelled(string nativeLanguage, string word);

    IReadOnlyList<string> Guesses(string nativeLanguage, string word);
}

/// <summary>NSSpellChecker over the Objective-C runtime. The learn and ignore selectors are never called.</summary>
[SupportedOSPlatform("macos")]
internal sealed class ObjcSpellChecker : INativeSpellChecker
{
    private const string AppKitPath = "/System/Library/Frameworks/AppKit.framework/AppKit";

    // NSNotFound is NSIntegerMax, so a misspelled word is any range that starts elsewhere.
    private static readonly nuint NotFound = (nuint)nint.MaxValue;

    private static readonly Lazy<Selectors> Loaded = new(Selectors.Load);

    public IReadOnlyList<string> AvailableLanguages()
    {
        var s = Loaded.Value;
        var pool = ObjcRuntime.PoolPush();
        try
        {
            var array = ObjcRuntime.Send(Shared(s), s.AvailableLanguages);
            return ReadStrings(s, array, int.MaxValue);
        }
        finally
        {
            ObjcRuntime.PoolPop(pool);
        }
    }

    // Only names from availableLanguages are passed, because an Objective-C exception would abort the process.
    public bool IsMisspelled(string nativeLanguage, string word)
    {
        var s = Loaded.Value;
        var pool = ObjcRuntime.PoolPush();
        try
        {
            nint wordCount = 0;
            var range = ObjcRuntime.CheckSpelling(
                Shared(s),
                s.CheckSpelling,
                MakeString(s, word),
                0,
                MakeString(s, nativeLanguage),
                false,
                0,
                ref wordCount);
            return range.Location != NotFound;
        }
        finally
        {
            ObjcRuntime.PoolPop(pool);
        }
    }

    public IReadOnlyList<string> Guesses(string nativeLanguage, string word)
    {
        var s = Loaded.Value;
        var pool = ObjcRuntime.PoolPush();
        try
        {
            var text = MakeString(s, word);
            var range = new NSRange { Location = 0, Length = (nuint)word.Length };
            var array = ObjcRuntime.Guesses(Shared(s), s.Guesses, range, text, MakeString(s, nativeLanguage), 0);
            return ReadStrings(s, array, ProofingService.MaxSuggestions * 2);
        }
        finally
        {
            ObjcRuntime.PoolPop(pool);
        }
    }

    private static IntPtr Shared(Selectors s)
    {
        var checker = ObjcRuntime.Send(s.SpellCheckerClass, s.SharedSpellChecker);
        if (checker == IntPtr.Zero)
            throw new InvalidOperationException("The macOS spell checker is not available.");

        return checker;
    }

    // Autoreleased, so it lives until the caller's pool is popped.
    private static IntPtr MakeString(Selectors s, string value)
    {
        var chars = Marshal.StringToHGlobalUni(value);
        try
        {
            return ObjcRuntime.StringWithCharacters(s.StringClass, s.StringWithCharacters, chars, (nuint)value.Length);
        }
        finally
        {
            Marshal.FreeHGlobal(chars);
        }
    }

    private static List<string> ReadStrings(Selectors s, IntPtr array, int limit)
    {
        var result = new List<string>();
        if (array == IntPtr.Zero)
            return result;

        var count = ObjcRuntime.SendCount(array, s.Count);
        for (nuint i = 0; i < count && result.Count < limit; i++)
        {
            var item = ObjcRuntime.SendIndex(array, s.ObjectAtIndex, i);
            if (item == IntPtr.Zero)
                continue;

            var utf8 = ObjcRuntime.Send(item, s.Utf8String);
            if (Marshal.PtrToStringUTF8(utf8) is { Length: > 0 } text)
                result.Add(text);
        }

        return result;
    }

    private sealed class Selectors
    {
        public IntPtr SpellCheckerClass { get; private init; }
        public IntPtr StringClass { get; private init; }
        public IntPtr SharedSpellChecker { get; private init; }
        public IntPtr AvailableLanguages { get; private init; }
        public IntPtr CheckSpelling { get; private init; }
        public IntPtr Guesses { get; private init; }
        public IntPtr StringWithCharacters { get; private init; }
        public IntPtr Utf8String { get; private init; }
        public IntPtr Count { get; private init; }
        public IntPtr ObjectAtIndex { get; private init; }

        public static Selectors Load()
        {
            // NSString and NSArray come with AppKit, which links Foundation.
            if (!NativeLibrary.TryLoad(AppKitPath, out _))
                throw new InvalidOperationException("AppKit could not be loaded.");

            var checkerClass = ObjcRuntime.GetClass("NSSpellChecker");
            var stringClass = ObjcRuntime.GetClass("NSString");
            if (checkerClass == IntPtr.Zero || stringClass == IntPtr.Zero)
                throw new InvalidOperationException("NSSpellChecker is not available.");

            return new Selectors
            {
                SpellCheckerClass = checkerClass,
                StringClass = stringClass,
                SharedSpellChecker = ObjcRuntime.Selector("sharedSpellChecker"),
                AvailableLanguages = ObjcRuntime.Selector("availableLanguages"),
                CheckSpelling = ObjcRuntime.Selector("checkSpellingOfString:startingAt:language:wrap:inSpellDocumentWithTag:wordCount:"),
                Guesses = ObjcRuntime.Selector("guessesForWordRange:inString:language:inSpellDocumentWithTag:"),
                StringWithCharacters = ObjcRuntime.Selector("stringWithCharacters:length:"),
                Utf8String = ObjcRuntime.Selector("UTF8String"),
                Count = ObjcRuntime.Selector("count"),
                ObjectAtIndex = ObjcRuntime.Selector("objectAtIndex:"),
            };
        }
    }
}

[StructLayout(LayoutKind.Sequential)]
internal struct NSRange
{
    public nuint Location;
    public nuint Length;
}

[SupportedOSPlatform("macos")]
internal static class ObjcRuntime
{
    private const string Lib = "/usr/lib/libobjc.A.dylib";

    [DllImport(Lib, EntryPoint = "objc_getClass")]
    public static extern IntPtr GetClass([MarshalAs(UnmanagedType.LPUTF8Str)] string name);

    [DllImport(Lib, EntryPoint = "sel_registerName")]
    public static extern IntPtr Selector([MarshalAs(UnmanagedType.LPUTF8Str)] string name);

    [DllImport(Lib, EntryPoint = "objc_autoreleasePoolPush")]
    public static extern IntPtr PoolPush();

    [DllImport(Lib, EntryPoint = "objc_autoreleasePoolPop")]
    public static extern void PoolPop(IntPtr pool);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern IntPtr Send(IntPtr receiver, IntPtr selector);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern nuint SendCount(IntPtr receiver, IntPtr selector);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern IntPtr SendIndex(IntPtr receiver, IntPtr selector, nuint index);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern IntPtr StringWithCharacters(IntPtr receiver, IntPtr selector, IntPtr characters, nuint length);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern NSRange CheckSpelling(
        IntPtr receiver,
        IntPtr selector,
        IntPtr text,
        nint start,
        IntPtr language,
        [MarshalAs(UnmanagedType.U1)] bool wrap,
        nint documentTag,
        ref nint wordCount);

    [DllImport(Lib, EntryPoint = "objc_msgSend")]
    public static extern IntPtr Guesses(
        IntPtr receiver,
        IntPtr selector,
        NSRange range,
        IntPtr text,
        IntPtr language,
        nint documentTag);
}
