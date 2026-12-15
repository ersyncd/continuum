#!/usr/bin/env python3
"""Build the precompiled Continuum archive for Linux x86-64."""

from package_release import main


if __name__ == "__main__":
    main(expected_system="Linux")
