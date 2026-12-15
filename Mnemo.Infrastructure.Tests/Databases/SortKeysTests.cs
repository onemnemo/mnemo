using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class SortKeysTests
{
    private const int Inserts = 1000;

    [Theory]
    [InlineData("a", true)]
    [InlineData("0a", true)]
    [InlineData("i00xy", true)]
    [InlineData("zzzzzzzzzzzz", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("a0", false)]
    [InlineData("0", false)]
    [InlineData("A", false)]
    [InlineData("a-b", false)]
    [InlineData("a b", false)]
    [InlineData("é", false)]
    public void A_key_is_valid_over_lowercase_base_36_without_a_trailing_zero(string? key, bool valid)
    {
        Assert.Equal(valid, SortKeys.IsValid(key));
    }

    [Fact]
    public void Between_nothing_and_nothing_makes_a_valid_key()
    {
        Assert.True(SortKeys.IsValid(SortKeys.Between(null, null)));
    }

    [Theory]
    [InlineData("a", "b")]
    [InlineData("a", "a1")]
    [InlineData("a", "a01")]
    [InlineData("a9zz", "aa")]
    [InlineData("i00xy", "i00xz")]
    [InlineData("1", "z")]
    [InlineData("zzzy", "zzzz")]
    [InlineData("0001", "0002")]
    [InlineData("a", null)]
    [InlineData("zzzzzz", null)]
    [InlineData(null, "a")]
    [InlineData(null, "001")]
    [InlineData(null, "0000001")]
    public void Between_is_strictly_between_its_neighbours(string? before, string? after)
    {
        for (var seed = 0; seed < 50; seed++)
        {
            var key = SortKeys.Between(before, after, new Random(seed));

            Assert.True(SortKeys.IsValid(key), key);
            if (before is not null)
                Assert.True(string.CompareOrdinal(before, key) < 0, $"{before} < {key}");
            if (after is not null)
                Assert.True(string.CompareOrdinal(key, after) < 0, $"{key} < {after}");
        }
    }

    [Theory]
    [InlineData("a0", "b")]
    [InlineData("a", "B")]
    [InlineData("", "b")]
    [InlineData("b", "a")]
    [InlineData("a", "a")]
    public void Between_refuses_an_invalid_or_misordered_pair(string before, string after)
    {
        Assert.Throws<ArgumentException>(() => SortKeys.Between(before, after));
    }

    [Fact]
    public void A_key_ends_in_two_characters_that_are_never_zero()
    {
        for (var seed = 0; seed < 200; seed++)
        {
            var key = SortKeys.Between("a", "b", new Random(seed));

            Assert.NotEqual('0', key[^1]);
            Assert.NotEqual('0', key[^2]);
        }
    }

    [Fact]
    public void Two_keys_between_the_same_neighbours_differ()
    {
        var first = SortKeys.Between("a", "b", new Random(1));
        var second = SortKeys.Between("a", "b", new Random(2));
        var keys = Enumerable.Range(0, 100).Select(seed => SortKeys.Between("a", "b", new Random(seed))).ToHashSet();

        Assert.NotEqual(first, second);
        Assert.True(keys.Count > 90, $"Only {keys.Count} of 100 keys differed.");
    }

    [Fact]
    public void Appending_a_thousand_keys_stays_short_and_ordered()
    {
        for (var seed = 0; seed < 20; seed++)
        {
            var random = new Random(seed);
            var keys = new List<string> { SortKeys.Between(null, null, random) };
            for (var i = 0; i < Inserts; i++)
            {
                keys.Add(SortKeys.Between(keys[^1], null, random));
                AssertOrdered(keys);
            }

            Assert.True(keys.Max(k => k.Length) < 12, $"seed {seed}: {keys.Max(k => k.Length)}");
        }
    }

    [Fact]
    public void Prepending_a_thousand_keys_stays_short_and_ordered()
    {
        for (var seed = 0; seed < 20; seed++)
        {
            var random = new Random(seed);
            var keys = new List<string> { SortKeys.Between(null, null, random) };
            for (var i = 0; i < Inserts; i++)
            {
                keys.Insert(0, SortKeys.Between(null, keys[0], random));
                AssertOrdered(keys);
            }

            Assert.True(keys.Max(k => k.Length) < 12, $"seed {seed}: {keys.Max(k => k.Length)}");
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_thousand_inserts_right_after_one_key_stay_under_eighty_characters(bool fixedKeyIsLast)
    {
        for (var seed = 0; seed < 20; seed++)
        {
            var random = new Random(seed);
            var keys = new List<string> { SortKeys.Between(null, null, random) };
            if (!fixedKeyIsLast)
                keys.Add(SortKeys.Between(keys[0], null, random));
            var fixedKey = keys[0];

            for (var i = 0; i < Inserts; i++)
            {
                var next = keys.Count > 1 ? keys[1] : null;
                keys.Insert(1, SortKeys.Between(fixedKey, next, random));
                AssertOrdered(keys);
            }

            Assert.Equal(fixedKey, keys[0]);
            Assert.True(keys.Max(k => k.Length) < 80, $"seed {seed}: {keys.Max(k => k.Length)}");
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_thousand_inserts_right_before_one_key_stay_under_eighty_characters(bool fixedKeyIsFirst)
    {
        for (var seed = 0; seed < 20; seed++)
        {
            var random = new Random(seed);
            var keys = new List<string> { SortKeys.Between(null, null, random) };
            if (!fixedKeyIsFirst)
                keys.Insert(0, SortKeys.Between(null, keys[0], random));
            var fixedKey = keys[^1];

            for (var i = 0; i < Inserts; i++)
            {
                var previous = keys.Count > 1 ? keys[^2] : null;
                keys.Insert(keys.Count - 1, SortKeys.Between(previous, fixedKey, random));
                AssertOrdered(keys);
            }

            Assert.Equal(fixedKey, keys[^1]);
            Assert.True(keys.Max(k => k.Length) < 80, $"seed {seed}: {keys.Max(k => k.Length)}");
        }
    }

    [Fact]
    public void Random_inserts_stay_ordered()
    {
        var random = new Random(7);
        var keys = new List<string> { SortKeys.Between(null, null, random) };
        for (var i = 0; i < 3000; i++)
        {
            var at = random.Next(keys.Count + 1);
            var before = at == 0 ? null : keys[at - 1];
            var after = at == keys.Count ? null : keys[at];
            keys.Insert(at, SortKeys.Between(before, after, random));
        }

        AssertOrdered(keys);
    }

    [Fact]
    public void A_key_from_another_build_is_accepted_as_a_neighbour()
    {
        foreach (var other in new[] { "a", "zzzzzzzzzzzzzzzzzzzz", "00000000001", "m5k2" })
        {
            Assert.True(string.CompareOrdinal(other, SortKeys.Between(other, null)) < 0);
            Assert.True(string.CompareOrdinal(SortKeys.Between(null, other), other) < 0);
        }
    }

    private static void AssertOrdered(List<string> keys)
    {
        for (var i = 1; i < keys.Count; i++)
        {
            if (string.CompareOrdinal(keys[i - 1], keys[i]) >= 0)
                Assert.Fail($"{keys[i - 1]} does not sort before {keys[i]} at {i}");
        }
    }
}
