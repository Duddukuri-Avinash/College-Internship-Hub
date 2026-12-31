from __future__ import annotations

from types import SimpleNamespace

from app.routers.skill_verification import (
    get_verifications,
    github_checks_pass,
)


def test_github_required_and_scored_checks() -> None:
    required = [{"passed": True}] * 3
    assert github_checks_pass(required + [{"passed": True}] * 3 + [{"passed": False}])
    assert not github_checks_pass(required[:2] + [{"passed": False}] + [{"passed": True}] * 4)


def test_github_verifications_are_hidden_but_other_skill_records_remain() -> None:
    rows = [
        SimpleNamespace(skill="Python", method="github", detail="https://github.com/user/repo", verified_at=None),
        SimpleNamespace(skill="React", method="github", detail=f"https://github.com/user/repo#source-tests-v2:{'a' * 40}", verified_at=None),
        SimpleNamespace(skill="SQL", method="quiz", detail="11", verified_at=None),
        SimpleNamespace(skill="Excel", method=None, detail=None, verified_at=None),
    ]

    class FakeScalars:
        def all(self):
            return rows

    class FakeDB:
        def scalars(self, query):
            return FakeScalars()

    user = SimpleNamespace(student=SimpleNamespace(id=1))
    result = get_verifications(user, FakeDB())
    assert [item["skill"] for item in result["verifications"]] == ["Excel"]
