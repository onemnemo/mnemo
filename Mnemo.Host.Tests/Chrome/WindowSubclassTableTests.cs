using System;
using System.Runtime.CompilerServices;
using Mnemo.Host.Chrome;

namespace Mnemo.Host.Tests.Chrome;

public sealed class WindowSubclassTableTests
{
    private static readonly IntPtr First = new(0x1010);
    private static readonly IntPtr Second = new(0x2020);
    private static readonly IntPtr FirstPrevious = new(0xAAAA);
    private static readonly IntPtr SecondPrevious = new(0xBBBB);

    [Fact]
    public void EachWindowForwardsToItsOwnPredecessor()
    {
        var table = new WindowSubclassTable();

        table.Add(First, Nothing(), FirstPrevious);
        table.Add(Second, Nothing(), SecondPrevious);

        Assert.Equal(FirstPrevious, table.PreviousProc(First));
        Assert.Equal(SecondPrevious, table.PreviousProc(Second));
        Assert.Equal(2, table.Count);
    }

    [Fact]
    public void AnUnknownWindowReportsNoPredecessor()
    {
        var table = new WindowSubclassTable();

        Assert.Equal(IntPtr.Zero, table.PreviousProc(First));
        Assert.Equal(IntPtr.Zero, table.Remove(First));
    }

    [Fact]
    public void ASecondWindowDoesNotReleaseTheFirstWindowsDelegate()
    {
        var table = new WindowSubclassTable();
        var first = AddForgettableDelegate(table, First, FirstPrevious);

        AddForgettableDelegate(table, Second, SecondPrevious);
        Collect();

        Assert.True(first.IsAlive);
        Assert.Equal(FirstPrevious, table.PreviousProc(First));
    }

    [Fact]
    public void ForgettingAWindowReleasesItsDelegate()
    {
        var table = new WindowSubclassTable();
        var only = AddForgettableDelegate(table, First, FirstPrevious);

        Assert.Equal(FirstPrevious, table.Remove(First));
        Collect();

        Assert.False(only.IsAlive);
        Assert.Equal(IntPtr.Zero, table.PreviousProc(First));
        Assert.Equal(0, table.Count);
    }

    [Fact]
    public void AReusedHandleReplacesWhatWasThere()
    {
        var table = new WindowSubclassTable();

        table.Add(First, Nothing(), FirstPrevious);
        table.Add(First, Nothing(), SecondPrevious);

        Assert.Equal(SecondPrevious, table.PreviousProc(First));
        Assert.Equal(1, table.Count);
    }

    private static WindowProc Nothing()
    {
        var token = new object();
        return (_, _, _, _) =>
        {
            GC.KeepAlive(token);
            return IntPtr.Zero;
        };
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static WeakReference AddForgettableDelegate(WindowSubclassTable table, IntPtr hwnd, IntPtr previous)
    {
        var subclass = Nothing();
        table.Add(hwnd, subclass, previous);
        return new WeakReference(subclass);
    }

    private static void Collect()
    {
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
    }
}
