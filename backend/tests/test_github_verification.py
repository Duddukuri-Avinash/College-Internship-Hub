from __future__ import annotations

from datetime import datetime, timedelta
from types import SimpleNamespace
import base64

import pytest
from fastapi import HTTPException

from app.models import GithubIdentity
import app.routers.github as github_module
from app.routers.github import (
    GithubVerify,
    _analyze_evidence,
    _content_paths,
    _dependency_imported,
    _identity_conflicts,
    _oauth_states,
    _owner_matches,
    _parse_repo_url,
    _skill_is_present,
    github_callback,
    verify_github,
)
from app.routers.skill_verification import github_checks_pass
from app.skill_catalog import TECHNICAL_SKILLS

PASSED_CHECKS = {"status": "passed", "passed": 1, "total": 1}


def test_state_mismatch_is_rejected() -> None:
    with pytest.raises(HTTPException) as error:
        github_callback(code="code", state="not-known")
    assert error.value.status_code == 400


def test_expired_state_is_rejected() -> None:
    _oauth_states["expired"] = (123, datetime.utcnow() - timedelta(seconds=1))
    try:
        with pytest.raises(HTTPException) as error:
            github_callback(code="code", state="expired")
        assert error.value.status_code == 400
    finally:
        _oauth_states.pop("expired", None)


def test_github_account_cannot_be_linked_to_two_users() -> None:
    identity = GithubIdentity(user_id=1, github_id="42", login="octocat")
    assert _identity_conflicts(identity, 2)
    assert not _identity_conflicts(identity, 1)


def test_owner_check_fails_for_someone_elses_repo() -> None:
    assert not _owner_matches("octocat", "someone-else")


def test_forks_are_rejected_by_required_check() -> None:
    checks = [
        {"passed": True},
        {"passed": False},
        {"passed": True},
        {"passed": True},
        {"passed": True},
        {"passed": True},
        {"passed": True},
    ]
    assert not github_checks_pass(checks)


def test_required_checks_and_three_of_four_scored_checks_pass() -> None:
    checks = [{"passed": True}] * 6 + [{"passed": False}]
    assert github_checks_pass(checks)


def test_non_technical_resume_only_skill_never_becomes_github_verified() -> None:
    assert "Negotiation" not in TECHNICAL_SKILLS
    assert "Communication" not in TECHNICAL_SKILLS


def test_repository_url_is_strict() -> None:
    assert _parse_repo_url("https://github.com/octocat/Hello-World")[2] == "https://github.com/octocat/Hello-World"
    with pytest.raises(HTTPException):
        _parse_repo_url("https://github.com/octocat/Hello-World/issues")

def test_source_selection_includes_code_and_tests_but_skips_generated_folders() -> None:
    paths = [
        "src/main.py",
        "tests/test_main.py",
        "node_modules/package/index.js",
        "README.md",
    ]
    selected = _content_paths(paths, "Python")
    assert "src/main.py" in selected
    assert "tests/test_main.py" in selected
    assert "README.md" not in selected
    assert "node_modules/package/index.js" not in selected
    assert "README.md" in _content_paths(paths)


def test_skill_check_requires_repository_evidence() -> None:
    assert not _skill_is_present(("python", "py"), "javascript node react")
    assert _skill_is_present(("python", "py"), "This repository uses Python for data processing")
    assert _dependency_imported("react", "const React = require('react')")


def test_manifest_readme_and_file_names_are_not_strong_evidence() -> None:
    evidence = _analyze_evidence(
        ["package.json", "Dockerfile", "README.md"],
        {"package.json": '{"dependencies":{"react":"18.0.0"}}', "Dockerfile": "FROM python:3.13", "README.md": "A React application"},
        {"JavaScript": 100, "Python": 20},
        PASSED_CHECKS,
    )
    by_skill = {item["skill"]: item for item in evidence}
    assert by_skill["React"]["strength"] == "weak"
    assert by_skill["Docker"]["strength"] == "weak"
    assert any("configuration alone is not proof" in item for item in by_skill["React"]["evidence"])


def test_substantive_source_and_test_code_are_strong_evidence() -> None:
    source = """
def summarize(values):
    total = 0
    positive = 0
    negative = 0
    zero = 0
    for value in values:
        if value > 0:
            total += value
            positive += 1
        elif value < 0:
            total += value
            negative += 1
        else:
            zero += 1
    if positive > negative:
        category = "positive"
    else:
        category = "balanced"
    if not values:
        category = "empty"
    average = total / len(values) if values else 0
    result = {"total": total, "average": average, "category": category}
    result["zero_count"] = zero
    return result
"""
    test = """
def test_summarize_reports_totals():
    values = [5, -2, 0]
    result = summarize(values)
    assert result["total"] == 3
    assert result["average"] == 1
    assert result["category"] == "balanced"
    assert result["zero_count"] == 1
"""
    evidence = _analyze_evidence(
        ["src/analysis.py", "tests/test_analysis.py"],
        {"src/analysis.py": source, "tests/test_analysis.py": test},
        {"Python": 100},
        PASSED_CHECKS,
    )
    python = next(item for item in evidence if item["skill"] == "Python")
    assert python["strength"] == "strong"
    assert any(item.startswith("Implementation evidence: src/analysis.py:") for item in python["evidence"])
    assert any(item.startswith("Related test code (not run): tests/test_analysis.py:") for item in python["evidence"])

    implementation_only = _analyze_evidence(["src/analysis.py"], {"src/analysis.py": source}, {"Python": 100}, PASSED_CHECKS)
    python = next(item for item in implementation_only if item["skill"] == "Python")
    assert python["strength"] == "strong"
    assert any("tests are supporting evidence" in item for item in python["evidence"])

    unrelated_test = """
def test_unrelated_value():
    actual = 1 + 1
    expected = 2
    assert actual == expected
    assert actual > 0
    assert expected > 0
    assert isinstance(actual, int)
"""
    evidence = _analyze_evidence(
        ["src/analysis.py", "tests/test_other.py"],
        {"src/analysis.py": source, "tests/test_other.py": unrelated_test},
        {"Python": 100},
        PASSED_CHECKS,
    )
    python = next(item for item in evidence if item["skill"] == "Python")
    assert python["strength"] == "strong"

    react_source = """
import React from "react"
export function ActivityList({items}) {
  const visible = items.filter((item) => item.active)
  const labels = visible.map((item) => item.name)
  const listTitle = "Activities"
  const activeCount = visible.length
  const heading = labels.join(", ")
  if (activeCount === 0) {
    return <p>No activities</p>
  }
  return (
    <ul aria-label={listTitle}>
      <li>{heading}</li>
      {visible.map((item) => (
        <li key={item.id}>
          <span>{item.name}</span>
          <span>{item.date}</span>
        </li>
      ))}
    </ul>
  )
}
"""
    react_test = """
import React from "react"
import {ActivityList} from "./ActivityList"
test("shows active activities", () => {
  const items = [{id: 1, name: "Meetup", active: true}]
  expect(ActivityList({items})).toBeTruthy()
  assert(items[0].active)
})
"""
    evidence = _analyze_evidence(
        ["src/ActivityList.jsx", "src/ActivityList.test.jsx"],
        {"src/ActivityList.jsx": react_source, "src/ActivityList.test.jsx": react_test},
        {"JavaScript": 100},
        PASSED_CHECKS,
    )
    react = next(item for item in evidence if item["skill"] == "React")
    assert react["strength"] == "strong"


def test_weak_evidence_does_not_verify() -> None:
    evidence = _analyze_evidence(["README.md"], {"README.md": "This is a Python project"}, {}, PASSED_CHECKS)
    python = next(item for item in evidence if item["skill"] == "Python")
    assert python["detected"] is True
    assert python["strength"] == "weak"

    extension_only = _analyze_evidence(["src/example.py"], {"src/example.py": "print('hello')"}, {"Python": 100}, PASSED_CHECKS)
    python = next(item for item in extension_only if item["skill"] == "Python")
    assert python["strength"] == "weak"


def test_source_and_test_code_remain_strong_when_github_checks_fail() -> None:
    source = """
def summarize(values):
    total = 0
    for value in values:
        total += value
    if not values:
        return 0
    count = len(values)
    minimum = min(values)
    maximum = max(values)
    positive = sum(value > 0 for value in values)
    negative = sum(value < 0 for value in values)
    average = total / count
    if minimum < 0:
        category = "mixed"
    else:
        category = "nonnegative"
    if category == "mixed" and maximum == 0:
        category = "negative"
    if positive > negative:
        average = round(average, 2)
    if average < minimum:
        average = minimum
    result = average
    return result
"""
    test = """
def test_summarize():
    actual = summarize([1, 2, 3])
    assert actual == 2
    assert actual > 0
    assert actual < 10
    assert isinstance(actual, float)
    assert summarize([]) == 0
"""
    result = _analyze_evidence(
        ["src/analysis.py", "tests/test_analysis.py"],
        {"src/analysis.py": source, "tests/test_analysis.py": test},
        {"Python": 100},
        {"status": "failed", "passed": 0, "total": 1},
    )
    python = next(item for item in result if item["skill"] == "Python")
    assert python["strength"] == "strong"
    assert "GitHub checks for this snapshot: failed (0/1 passing)" in python["evidence"]


def test_sql_source_can_be_strong_without_tests_or_github_checks() -> None:
    sql_source = """
IF OBJECT_ID('bronze.customers', 'U') IS NOT NULL DROP TABLE bronze.customers;
CREATE TABLE bronze.customers (
    customer_id INT,
    customer_key NVARCHAR(50),
    first_name NVARCHAR(50),
    last_name NVARCHAR(50),
    email_address NVARCHAR(100),
    created_date DATE
);
IF OBJECT_ID('bronze.orders', 'U') IS NOT NULL DROP TABLE bronze.orders;
CREATE TABLE bronze.orders (
    order_id INT,
    customer_id INT,
    order_date DATE,
    order_total DECIMAL(12, 2),
    order_status NVARCHAR(20),
    currency NVARCHAR(3),
    sales_channel NVARCHAR(30),
    tax_amount DECIMAL(10, 2),
    discount_amount DECIMAL(10, 2)
);
"""
    result = _analyze_evidence(
        ["sql/bronze_schema.sql"],
        {"sql/bronze_schema.sql": sql_source},
        {"SQL": 100},
        {"status": "none", "passed": 0, "total": 0},
    )
    sql_skill = next(item for item in result if item["skill"] == "SQL")
    assert sql_skill["strength"] == "strong"
    assert any("tests are supporting evidence" in item for item in sql_skill["evidence"])


def test_short_substantive_source_can_be_strong_without_tests() -> None:
    source = """
def clamp(value):
    adjusted = value
    if adjusted < 0:
        return 0
    return adjusted
"""
    result = _analyze_evidence(
        ["src/clamp.py"],
        {"src/clamp.py": source},
        {"Python": 100},
        {"status": "unavailable", "passed": 0, "total": 0},
    )
    python = next(item for item in result if item["skill"] == "Python")
    assert python["strength"] == "strong"
    assert any("GitHub checks for this snapshot: unavailable" in item for item in python["evidence"])


@pytest.mark.parametrize(
    ("check_response", "expected_status"),
    [
        ({"total_count": 1, "check_runs": [{"status": "completed", "conclusion": "success"}]}, "passed"),
        ({"total_count": 1, "check_runs": [{"status": "completed", "conclusion": "failure"}]}, "failed"),
        ({"total_count": 1, "check_runs": [{"status": "in_progress", "conclusion": None}]}, "pending"),
        ({"total_count": 0, "check_runs": []}, "none"),
    ],
)
def test_github_checks_statuses(monkeypatch, check_response, expected_status) -> None:
    def fake_request(url: str, token: str | None = None) -> object:
        return check_response if "/check-runs?" in url else {"total_count": 0, "state": "pending"}

    monkeypatch.setattr(github_module, "_github_request", fake_request)
    result = github_module._github_checks("https://api.github.com/repos/octocat/project", "a" * 40)
    assert result["status"] == expected_status


def test_github_checks_unavailable_is_reported(monkeypatch) -> None:
    def unavailable(url: str, token: str | None = None) -> object:
        raise HTTPException(status_code=503, detail="unavailable")

    monkeypatch.setattr(github_module, "_github_request", unavailable)
    result = github_module._github_checks("https://api.github.com/repos/octocat/project", "a" * 40)
    assert result["status"] == "unavailable"


def test_verification_uses_mocked_github_api(monkeypatch) -> None:
    files = {
        "README.md": "Python project documentation.",
        "requirements.txt": "fastapi",
        "src/analysis.py": """
def summarize(values):
    total = 0
    positive = 0
    negative = 0
    zero = 0
    for value in values:
        if value > 0:
            total += value
            positive += 1
        elif value < 0:
            total += value
            negative += 1
        else:
            zero += 1
    if positive > negative:
        category = "positive"
    else:
        category = "balanced"
    if not values:
        category = "empty"
    average = total / len(values) if values else 0
    result = {"total": total, "average": average, "category": category}
    result["zero_count"] = zero
    return result
""",
        "tests/test_analysis.py": """
def test_summarize_reports_totals():
    values = [5, -2, 0]
    result = summarize(values)
    assert result["total"] == 3
    assert result["average"] == 1
    assert result["category"] == "balanced"
    assert result["zero_count"] == 1
""",
    }

    def fake_github_request(url: str, token: str | None = None) -> object:
        if url.endswith("/commits/main"):
            return {"sha": "a" * 40}
        if "/check-runs?" in url:
            return {"total_count": 1, "check_runs": [{"status": "completed", "conclusion": "success"}]}
        if url.endswith("/status"):
            return {"total_count": 0, "state": "pending"}
        if url.endswith("/languages"):
            return {"Python": 1000}
        if "/git/trees/" in url and "?recursive=1" in url:
            return {"tree": [{"path": path, "type": "blob"} for path in files]}
        for path, content in files.items():
            if f"/contents/{path}" in url:
                encoded = base64.b64encode(content.encode()).decode()
                return {"encoding": "base64", "content": encoded, "size": len(content.encode())}
        return {
            "fork": False,
            "size": 25,
            "description": "A Python project",
            "topics": [],
            "owner": {"login": "octocat"},
            "default_branch": "main",
        }

    class FakeDB:
        def __init__(self) -> None:
            self.identity = GithubIdentity(user_id=1, github_id="42", login="octocat")
            self.scalar_calls = 0
            self.saved: list[object] = []

        def get(self, model, key):
            return self.identity if model is GithubIdentity else None

        def scalar(self, query):
            self.scalar_calls += 1
            return None

        def add(self, value):
            self.saved.append(value)

        def commit(self):
            return None

    monkeypatch.setattr(github_module, "_github_request", fake_github_request)
    user = SimpleNamespace(id=1, student=SimpleNamespace(id=10))
    db = FakeDB()
    result = verify_github(
        GithubVerify(skill="Python", repo_url="https://github.com/octocat/project"),
        user,
        db,
    )
    assert result["passed"] is True
    assert result["strength"] == "strong"
    assert result["scan"]["complete"] is True
    assert db.saved == []


def test_strong_evidence_verifies_without_commit_history(monkeypatch) -> None:
    monkeypatch.setattr(github_module, "_repo_analysis", lambda url, identity, target_skill=None: (
        url,
        "a" * 40,
        {},
        {},
        [{"skill": "Python", "detected": True, "strength": "strong", "evidence": ["implementation and related test code found"]}],
        {"complete": True, "filesDiscovered": 2, "filesExamined": 2, "sourceFilesExamined": 2, "warnings": []},
        PASSED_CHECKS,
    ))

    class FakeDB:
        def __init__(self) -> None:
            self.identity = GithubIdentity(user_id=1, github_id="42", login="octocat")
            self.saved: list[object] = []
        def get(self, model, key): return self.identity
        def scalar(self, query): return None
        def add(self, value): self.saved.append(value)
        def commit(self): return None

    db = FakeDB()
    result = verify_github(
        GithubVerify(skill="Python", repo_url="https://github.com/octocat/project"),
        SimpleNamespace(id=1, student=SimpleNamespace(id=10)),
        db,
    )
    assert result["passed"] is True
    assert db.saved == []


def test_changed_commit_is_rechecked_against_latest_code(monkeypatch) -> None:
    monkeypatch.setattr(github_module, "_repo_analysis", lambda url, identity, target_skill=None: (
        url,
        "b" * 40,
        {},
        {},
        [{"skill": "Python", "detected": True, "strength": "strong", "evidence": []}],
        {"complete": True, "filesDiscovered": 2, "filesExamined": 2, "sourceFilesExamined": 2, "warnings": []},
        PASSED_CHECKS,
    ))

    class FakeDB:
        identity = GithubIdentity(user_id=1, github_id="42", login="octocat")

        def __init__(self) -> None:
            self.saved: list[object] = []

        def get(self, model, key):
            return self.identity

        def scalar(self, query):
            return None

        def add(self, value):
            self.saved.append(value)

        def commit(self):
            return None

    db = FakeDB()
    result = verify_github(
        GithubVerify(skill="Python", repo_url="https://github.com/octocat/project"),
        SimpleNamespace(id=1, student=SimpleNamespace(id=10)),
        db,
    )
    assert result["passed"] is True
    assert result["commit_sha"] == "b" * 40
    assert db.saved == []


def test_incomplete_scan_does_not_save_verification(monkeypatch) -> None:
    monkeypatch.setattr(github_module, "_repo_analysis", lambda url, identity, target_skill=None: (
        url,
        "a" * 40,
        {},
        {},
        [{"skill": "Python", "detected": True, "strength": "strong", "evidence": ["source and tests found"]}],
        {"complete": False, "filesDiscovered": 101, "filesExamined": 100, "sourceFilesExamined": 100, "warnings": ["Partial scan"]},
        PASSED_CHECKS,
    ))

    class FakeDB:
        def __init__(self) -> None:
            self.identity = GithubIdentity(user_id=1, github_id="42", login="octocat")
            self.saved: list[object] = []
        def get(self, model, key): return self.identity
        def scalar(self, query): return None
        def add(self, value): self.saved.append(value)
        def commit(self): return None

    db = FakeDB()
    result = verify_github(
        GithubVerify(skill="Python", repo_url="https://github.com/octocat/project"),
        SimpleNamespace(id=1, student=SimpleNamespace(id=10)),
        db,
    )
    assert result["passed"] is False
    assert result["scan"]["complete"] is False
    assert db.saved == []


def test_wrong_owner_and_fork_are_rejected() -> None:
    with pytest.raises(HTTPException) as owner_error:
        github_module._repo_analysis("https://github.com/someone/project", GithubIdentity(user_id=1, github_id="42", login="octocat"))
    assert owner_error.value.status_code == 403

    original = github_module._github_request
    try:
        github_module._github_request = lambda url, token=None: {"fork": True, "size": 1} if "/repos/" in url and "/languages" not in url and "/git/" not in url else {}
        with pytest.raises(HTTPException) as fork_error:
            github_module._repo_analysis("https://github.com/octocat/project", GithubIdentity(user_id=1, github_id="42", login="octocat"))
        assert fork_error.value.status_code == 400
    finally:
        github_module._github_request = original
