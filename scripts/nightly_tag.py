#!/usr/bin/env python3
"""Prints the tag the next nightly build gets, given every existing tag.

A nightly is a prerelease of the newest version that it can still sort above. Once a version has
an rc or a release, a nightly of that version would read as a downgrade, so the nightly moves to
the next patch version instead. The release guard is the judge of what sorts above what, so this
and the release workflow cannot disagree.

Usage: git tag -l 'v*' | nightly_tag.py [--core X.Y.Z]
"""

import argparse
import functools
import sys

from release_version_guard import blocking_tags, compare, parse


def _nightly_number(pre):
    if len(pre) == 2 and pre[0] == "nightly" and pre[1].isdigit():
        return int(pre[1])
    return 0


def next_nightly(existing, core=None):
    """The next nightly tag for the given tags, optionally pinned to a core version like 0.9.0."""
    versions = [(tag, parse(tag)) for tag in existing]
    versions = [(tag, version) for tag, version in versions if version is not None]

    def candidate(target_core):
        numbers = [_nightly_number(v[1]) for _, v in versions if v[0] == target_core]
        n = max(numbers, default=0) + 1
        return "v{}.{}.{}-nightly.{}".format(*target_core, n)

    if core is not None:
        pinned = parse("v" + core)
        if pinned is None or pinned[1]:
            raise ValueError(f"{core} is not a plain X.Y.Z version")
        tag = candidate(pinned[0])
    elif not versions:
        raise ValueError("there are no release tags to number a nightly from")
    else:
        newest = max(versions, key=functools.cmp_to_key(lambda a, b: compare(a[1], b[1])))[1]
        tag = candidate(newest[0])
        if blocking_tags(tag, existing):
            major, minor, patch = newest[0]
            tag = candidate((major, minor, patch + 1))

    blockers = blocking_tags(tag, existing)
    if blockers:
        raise ValueError(f"{tag} would not sort above {', '.join(blockers)}")
    return tag


def main(argv, stdin):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--core", help="number the nightly as a prerelease of this X.Y.Z")
    args = parser.parse_args(argv[1:])
    tags = [line.strip() for line in stdin if line.strip()]
    try:
        print(next_nightly(tags, args.core or None))
    except ValueError as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv, sys.stdin))
