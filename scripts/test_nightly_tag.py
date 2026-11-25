"""Run from the repository root: python3 -m unittest discover -s scripts -p "test_*.py"."""

import unittest

from nightly_tag import next_nightly


class NextNightlyTests(unittest.TestCase):
    def test_counts_up_from_the_newest_nightly(self):
        tags = ["v0.8.1", "v0.8.2-nightly.1", "v0.8.2-nightly.2"]
        self.assertEqual(next_nightly(tags), "v0.8.2-nightly.3")

    def test_moves_to_the_next_patch_after_a_release(self):
        tags = ["v0.8.1", "v0.8.2-nightly.1", "v0.8.2"]
        self.assertEqual(next_nightly(tags), "v0.8.3-nightly.1")

    def test_moves_to_the_next_patch_after_an_rc(self):
        tags = ["v0.8.2-nightly.4", "v0.8.2-rc.1"]
        self.assertEqual(next_nightly(tags), "v0.8.3-nightly.1")

    def test_stays_on_a_version_whose_beta_it_still_sorts_above(self):
        tags = ["v0.8.2", "v0.9.0-beta.1"]
        self.assertEqual(next_nightly(tags), "v0.9.0-nightly.1")

    def test_a_pinned_core_continues_its_own_numbering(self):
        tags = ["v0.8.2", "v0.9.0-nightly.3"]
        self.assertEqual(next_nightly(tags, "0.9.0"), "v0.9.0-nightly.4")

    def test_a_pinned_core_below_a_release_is_refused(self):
        with self.assertRaises(ValueError):
            next_nightly(["v0.9.0"], "0.8.5")

    def test_ignores_tags_that_are_not_versions(self):
        tags = ["latest", "v0.8.2", "release-candidate"]
        self.assertEqual(next_nightly(tags), "v0.8.3-nightly.1")


if __name__ == "__main__":
    unittest.main()
