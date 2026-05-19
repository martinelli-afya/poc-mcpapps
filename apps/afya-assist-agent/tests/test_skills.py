from __future__ import annotations

import pytest

from afya_assist_agent.skills import _validate_name


@pytest.mark.parametrize(
    "name",
    [
        "x",
        "triagem-clinica",
        "abc123",
        "a1-b2-c3",
        "a" * 64,
    ],
)
def test_validate_name_accepts_valid(name):
    assert _validate_name(name) is True


@pytest.mark.parametrize(
    "name",
    [
        "",
        "-leading",
        "trailing-",
        "double--hyphen",
        "Upper",
        "with space",
        "with_underscore",
        "with.dot",
        "a" * 65,
    ],
)
def test_validate_name_rejects_invalid(name):
    assert _validate_name(name) is False
