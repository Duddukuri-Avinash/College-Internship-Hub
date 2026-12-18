from __future__ import annotations

import base64
import fnmatch
import json
import re
import secrets
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, get_db
from app.models import GithubIdentity, User, Verification
from app.routers.auth import current_user
from app.routers.skill_verification import (
    GITHUB_VERIFICATION_DETAIL_PREFIX,
    _check_skill,
    _rate_limit,
    _student_id,
    github_checks_pass,
)
from app.skill_catalog import KEYWORDS, TECHNICAL_SKILLS


router = APIRouter()
EVIDENCE_RULES_PATH = Path(__file__).resolve().parents[2] / "skill_evidence.json"
MAX_TREE_ENTRIES = 5000
MAX_FILE_BYTES = 100 * 1024
MAX_ANALYSIS_FILES = 100
MAX_ANALYSIS_BYTES = 4 * 1024 * 1024
SOURCE_EXTENSIONS = {
    ".c", ".cc", ".cpp", ".cs", ".cxx", ".dart", ".ex", ".exs", ".fs", ".fsx",
    ".go", ".graphql", ".h", ".hpp", ".hs", ".html", ".java", ".js", ".jsx", ".kt",
    ".kts", ".lua", ".m", ".mjs", ".mm", ".php", ".pl", ".py", ".r", ".rb", ".rs",
    ".scala", ".scss", ".sh", ".sql", ".swift", ".tf", ".ts", ".tsx", ".vue",
}
OAUTH_STATE_LIFETIME = timedelta(minutes=10)
_oauth_states: dict[str, tuple[int, datetime]] = {}


class GithubVerify(BaseModel):
    skill: str = Field(min_length=1, max_length=120)
    repo_url: str = Field(min_length=1, max_length=300)


class GithubAnalyze(BaseModel):
    repo_url: str = Field(min_length=1, max_length=300)


def _frontend_redirect(message: str) -> RedirectResponse:
    return RedirectResponse(f"{settings.frontend_url}/?github={urllib.parse.quote(message)}")


def _github_request(url: str, token: str | None = None) -> object:
    headers = {"accept": "application/vnd.github+json", "user-agent": "InternHub"}
    if token:
        headers["authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read())
    except HTTPError as error:
        if error.code == 404:
            raise HTTPException(status_code=404, detail="GitHub repository or README was not found.") from error
        if error.code in (401, 403):
            raise HTTPException(status_code=503, detail="GitHub rate limit or authorization prevented this check.") from error
        raise HTTPException(status_code=502, detail="GitHub returned an error.") from error
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=502, detail="GitHub could not be reached.") from error


def _require_github_config() -> None:
    if not settings.github_client_id or not settings.github_client_secret or not settings.github_redirect_uri:
        raise HTTPException(status_code=503, detail="GitHub sign-in is not configured.")


def _parse_repo_url(value: str) -> tuple[str, str, str]:
    parsed = urllib.parse.urlsplit(value.strip())
    parts = parsed.path.split("/")
    if (
        parsed.scheme != "https"
        or parsed.netloc != "github.com"
        or parsed.query
        or parsed.fragment
        or len(parts) != 3
        or not parts[1]
        or not parts[2]
        or parts[2].endswith(".git")
    ):
        raise HTTPException(status_code=422, detail="Enter a repository URL in the form https://github.com/owner/repository.")
    owner, repo = parts[1], parts[2]
    return owner, repo, f"https://github.com/{owner}/{repo}"


def _identity_conflicts(existing: GithubIdentity | None, user_id: int) -> bool:
    return existing is not None and existing.user_id != user_id


def _owner_matches(login: str, owner: str) -> bool:
    return login.casefold() == owner.casefold()


def _github_verification_detail(repo_url: str, commit_sha: str) -> str:
    return f"{repo_url}{GITHUB_VERIFICATION_DETAIL_PREFIX}{commit_sha}"


@router.get("/github/login")
def github_login(user: User = Depends(current_user)) -> RedirectResponse:
    _require_github_config()
    state = secrets.token_urlsafe(32)
    _oauth_states[state] = (user.id, datetime.utcnow() + OAUTH_STATE_LIFETIME)
    query = urllib.parse.urlencode(
        {
            "client_id": settings.github_client_id,
            "redirect_uri": settings.github_redirect_uri,
            "state": state,
        }
    )
    return RedirectResponse(f"https://github.com/login/oauth/authorize?{query}")


@router.get("/github/callback")
def github_callback(code: str | None = Query(default=None), state: str | None = Query(default=None)) -> RedirectResponse:
    if not state or not code:
        raise HTTPException(status_code=400, detail="GitHub callback is missing code or state.")
    state_data = _oauth_states.pop(state, None)
    if state_data is None or datetime.utcnow() > state_data[1]:
        raise HTTPException(status_code=400, detail="Invalid or expired GitHub OAuth state.")
    _require_github_config()
    request = urllib.request.Request(
        "https://github.com/login/oauth/access_token",
        data=urllib.parse.urlencode(
            {
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "code": code,
                "redirect_uri": settings.github_redirect_uri,
            }
        ).encode(),
        headers={"accept": "application/json", "content-type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            token_response = json.loads(response.read())
    except HTTPError as error:
        try:
            token_response = json.loads(error.read())
        except (OSError, ValueError):
            token_response = {}
        provider_error = token_response.get("error_description") or token_response.get("error")
        if provider_error:
            raise HTTPException(status_code=400, detail=f"GitHub token exchange failed: {provider_error}") from error
        raise HTTPException(status_code=502, detail="GitHub sign-in failed during token exchange.") from error
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=502, detail="GitHub sign-in failed.") from error
    token = token_response.get("access_token") if isinstance(token_response, dict) else None
    if not token:
        provider_error = token_response.get("error_description") or token_response.get("error") if isinstance(token_response, dict) else None
        detail = f"GitHub token exchange failed: {provider_error}" if provider_error else "GitHub did not return an access token."
        raise HTTPException(status_code=400, detail=detail)

    profile = _github_request("https://api.github.com/user", token)
    if not isinstance(profile, dict) or not profile.get("id") or not profile.get("login"):
        raise HTTPException(status_code=502, detail="GitHub returned an invalid profile.")
    github_id, login = str(profile["id"]), str(profile["login"])
    with SessionLocal() as db:
        linked = db.scalar(select(GithubIdentity).where(GithubIdentity.github_id == github_id))
        if _identity_conflicts(linked, state_data[0]):
            return _frontend_redirect("already-linked")
        identity = db.get(GithubIdentity, state_data[0])
        if identity is None:
            db.add(GithubIdentity(user_id=state_data[0], github_id=github_id, login=login))
        else:
            identity.github_id = github_id
            identity.login = login
        try:
            db.commit()
        except IntegrityError as error:
            db.rollback()
            return _frontend_redirect("already-linked")
    return _frontend_redirect("connected")


@router.get("/github/status")
def github_status(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    _student_id(user)
    identity = db.get(GithubIdentity, user.id)
    return {"connected": identity is not None, "login": identity.login if identity else None}


@router.delete("/github/disconnect")
def github_disconnect(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, bool]:
    _student_id(user)
    identity = db.get(GithubIdentity, user.id)
    if identity is not None:
        db.delete(identity)
        db.commit()
    return {"connected": False}


def _skill_text(repo: dict[str, object], languages: object, readme_text: str) -> str:
    language_text = " ".join(languages.keys()) if isinstance(languages, dict) else ""
    topics = repo.get("topics", [])
    topic_text = " ".join(str(topic) for topic in topics) if isinstance(topics, list) else str(topics)
    return " ".join((language_text, topic_text, str(repo.get("description") or ""), readme_text)).lower()


def _skill_is_present(keywords: tuple[str, ...], text: str) -> bool:
    return any(re.search(rf"(?<![a-z0-9]){re.escape(keyword.casefold())}(?![a-z0-9])", text.casefold()) for keyword in keywords)


def _load_evidence_rules() -> dict[str, dict[str, list[str]]]:
    try:
        payload = json.loads(EVIDENCE_RULES_PATH.read_text(encoding="utf-8"))
        rules = payload.get("skills", {})
        if not isinstance(rules, dict):
            raise ValueError("skills must be an object")
        return {skill: rule for skill, rule in rules.items() if isinstance(skill, str) and isinstance(rule, dict)}
    except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=500, detail="Skill evidence rules are unavailable.") from error


def _tree_paths(repo_tree: object) -> list[str]:
    if not isinstance(repo_tree, dict) or not isinstance(repo_tree.get("tree"), list):
        return []
    return [
        str(item.get("path"))
        for item in repo_tree["tree"][:MAX_TREE_ENTRIES]
        if isinstance(item, dict) and item.get("path") and item.get("type") in (None, "blob")
    ]


def _extension(path: str) -> str:
    return Path(path).suffix.casefold()


def _is_test_path(path: str) -> bool:
    return bool(re.search(r"(^|/)(tests?|specs?)(/|$)|(^|[._-])(test|spec)[._-]", path, re.IGNORECASE))


def _meaningful_lines(content: str) -> list[tuple[int, str]]:
    return [
        (number, line.strip())
        for number, line in enumerate(content.splitlines(), start=1)
        if line.strip() and not re.match(r"^(?://|#|--|/\*|\*|<!--|REM\b)", line.strip(), re.IGNORECASE)
    ]


def _has_implementation_shape(content: str) -> bool:
    structure = re.compile(r"\b(function|def|class|fn|func|if|for|while|switch|return|SELECT|CREATE|export|async)\b", re.IGNORECASE)
    return any(structure.search(line) for _, line in _meaningful_lines(content))


def _has_substantive_code(content: str) -> bool:
    lines = _meaningful_lines(content)
    return len(lines) >= 5 and _has_implementation_shape(content)


def _has_test_code(path: str, content: str) -> bool:
    code = "\n".join(line for _, line in _meaningful_lines(content))
    return (
        _is_test_path(path)
        and len(_meaningful_lines(content)) >= 7
        and bool(re.search(r"\b(test|it|describe|assert|expect|pytest|unittest)\b", code, re.IGNORECASE))
    )


def _declared_symbols(content: str) -> set[str]:
    symbols = set(re.findall(r"\b(?:def|class|function|fn|func)\s+([A-Za-z_$][\w$]*)", content))
    symbols.update(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=", content))
    return symbols


def _test_references_source(source_path: str, source_content: str, test_content: str) -> bool:
    source_name = source_path.rsplit("/", 1)[-1]
    module_name = source_name.rsplit(".", 1)[0].casefold()
    import_lines = [
        line for _, line in _meaningful_lines(test_content)
        if re.search(r"\b(from|import|require)\b", line, re.IGNORECASE)
    ]
    if any(module_name in line.casefold() for line in import_lines):
        return True
    test_lines = [
        line for _, line in _meaningful_lines(test_content)
        if not re.match(r"^(?:def\s+test_|(?:async\s+)?function\s+test\b|(?:test|it|describe)\s*\()", line, re.IGNORECASE)
    ]
    return any(
        re.search(rf"\b{re.escape(symbol)}\b", line)
        for symbol in _declared_symbols(source_content)
        for line in test_lines
    )


def _source_excerpt(path: str, content: str) -> str | None:
    structure = re.compile(r"\b(function|def|class|fn|func|if|for|while|switch|return|SELECT|CREATE|export|async)\b", re.IGNORECASE)
    for number, line in _meaningful_lines(content):
        if structure.search(line):
            return f"{path}:{number} {line[:140]}"
    return None


def _dependency_imported(dependency: str, content: str) -> bool:
    escaped = re.escape(dependency)
    module_specifier = re.compile(rf"\b(?:from|import|require)\s*\(?\s*['\"]{escaped}(?:/[^'\"]*)?['\"]", re.IGNORECASE)
    python_import = re.compile(rf"\b(?:from|import)\s+{escaped}(?:\b|\.)", re.IGNORECASE)
    return bool(module_specifier.search(content) or python_import.search(content))


def _extensions_for_rule(rule: dict[str, list[str]]) -> set[str]:
    extensions = {
        str(extension).casefold()
        for extension in rule.get("extensions", [])
        if str(extension).casefold() in SOURCE_EXTENSIONS
    }
    if ".jsx" in extensions:
        extensions.add(".js")
    if ".tsx" in extensions:
        extensions.add(".ts")
    return extensions


def _content_paths(paths: list[str], target_skill: str | None = None) -> list[str]:
    selected: list[str] = []
    rules = _load_evidence_rules()
    target_rule = rules.get(target_skill, {}) if target_skill else {}
    names = {
        "package.json", "requirements.txt", "pyproject.toml", "pom.xml", "build.gradle",
        "dockerfile", "docker-compose.yml", "cargo.toml", "go.mod", "gemfile",
        "composer.json", "pubspec.yaml", "makefile",
    }
    declared_names = [
        str(file_name).casefold()
        for rule in ([target_rule] if target_skill else rules.values())
        for file_name in rule.get("file_names", [])
    ]
    target_extensions = _extensions_for_rule(target_rule)
    for path in paths:
        normalized = path.casefold()
        name = normalized.rsplit("/", 1)[-1]
        if re.search(r"(^|/)(node_modules|vendor|dist|build|coverage|\.next|\.venv|venv|target|out)/", normalized):
            continue
        extension = _extension(path)
        source_file = extension in SOURCE_EXTENSIONS and (
            target_skill is None or not target_extensions or extension in target_extensions or _is_test_path(path)
        )
        declared_evidence_file = not target_skill and any(
            normalized == pattern
            or fnmatch.fnmatch(name, pattern)
            or normalized.startswith(pattern.rstrip("/") + "/")
            for pattern in declared_names
        )
        supporting_file = not target_skill and (
            name in names or declared_evidence_file or normalized.startswith(".github/workflows/") or name.startswith("readme")
        )
        if source_file or supporting_file:
            selected.append(path)
    return sorted(selected, key=lambda path: (
        0 if _is_test_path(path) else 1 if _extension(path) in SOURCE_EXTENSIONS else 2,
        path.casefold(),
    ))


def _decode_content(payload: object) -> str | None:
    if not isinstance(payload, dict) or payload.get("encoding") != "base64":
        return None
    try:
        content = base64.b64decode(str(payload.get("content", "")), validate=False)
        if int(payload.get("size", len(content))) > MAX_FILE_BYTES or len(content) > MAX_FILE_BYTES:
            return None
        return content.decode("utf-8", "ignore")
    except (ValueError, TypeError):
        return None


def _file_evidence(paths: list[str], contents: dict[str, str], rule: dict[str, list[str]]) -> list[str]:
    evidence: list[str] = []
    rule_names = [str(value).casefold() for value in rule.get("file_names", [])]
    extensions = [str(value).casefold() for value in rule.get("extensions", [])]
    matches = 0
    for path in paths:
        normalized = path.casefold()
        name = normalized.rsplit("/", 1)[-1]
        if any(normalized == value or fnmatch.fnmatch(name, value) or normalized.startswith(value.rstrip("/") + "/") for value in rule_names):
            matches += 1
            if matches <= 5:
                evidence.append(f"{path} is present; file presence alone is not proof of the skill")
        else:
            matched_extension = next((extension for extension in extensions if normalized.endswith(extension)), None)
            if matched_extension:
                matches += 1
                if matches <= 5:
                    evidence.append(f"{path} has a {matched_extension} extension; source contents are checked separately")
    if matches > 5:
        evidence.append(f"{matches - 5} additional matching files were not listed")
    return evidence


def _readme_evidence(contents: dict[str, str], rule: dict[str, list[str]]) -> list[str]:
    readme = " ".join(content for path, content in contents.items() if path.casefold().rsplit("/", 1)[-1].startswith("readme"))
    return [
        f"README mentions {keyword}; documentation alone is not proof"
        for keyword in rule.get("readme_keywords", [])
        if _skill_is_present((str(keyword),), readme)
    ]


def _analyze_evidence(
    paths: list[str],
    contents: dict[str, str],
    languages: object,
    checks: dict[str, object],
) -> list[dict[str, object]]:
    rules = _load_evidence_rules()
    language_names = {str(language).casefold() for language in languages} if isinstance(languages, dict) else set()
    source_files = [(path, content) for path, content in contents.items() if _extension(path) in SOURCE_EXTENSIONS]
    test_files = [(path, content) for path, content in source_files if _is_test_path(path)]
    results: list[dict[str, object]] = []
    for skill, rule in rules.items():
        evidence = _file_evidence(paths, contents, rule)
        language_skill = any(str(language).casefold() == skill.casefold() for language in rule.get("languages", []))
        dependencies = [str(value) for value in rule.get("dependency_names", [])]
        relevant_extensions = _extensions_for_rule(rule)
        source_matches = []
        imported_evidence_count = 0
        for path, content in source_files:
            if _is_test_path(path):
                continue
            if language_skill:
                if _extension(path) in relevant_extensions:
                    source_matches.append((path, content))
            elif any(_dependency_imported(dependency, content) for dependency in dependencies):
                source_matches.append((path, content))
                for dependency in dependencies:
                    if _dependency_imported(dependency, content) and imported_evidence_count < 5:
                        evidence.append(f"{path} imports {dependency}")
                        imported_evidence_count += 1
        substantive_sources = [(path, content) for path, content in source_matches if _has_substantive_code(content)]
        substantive_tests = [
            (path, content)
            for path, content in test_files
            if _has_test_code(path, content)
            and any(
                _test_references_source(source_path, source_content, content)
                for source_path, source_content in substantive_sources
            )
        ]
        for path, content in substantive_sources[:3]:
            excerpt = _source_excerpt(path, content)
            if excerpt:
                evidence.append(f"Implementation evidence: {excerpt}")
        if substantive_tests:
            path, content = substantive_tests[0]
            excerpt = _source_excerpt(path, content)
            evidence.append(
                f"Related test code (not run): {excerpt}"
                if excerpt
                else f"Related test code found (not run) in {path}"
            )
        if substantive_sources:
            if not substantive_tests:
                evidence.append("No related test code was found; tests are supporting evidence.")
            evidence.append(
                f"GitHub checks for this snapshot: {checks['status']} "
                f"({checks['passed']}/{checks['total']} passing)"
            )
        for path, content in contents.items():
            if _extension(path) in SOURCE_EXTENSIONS or path.casefold().rsplit("/", 1)[-1].startswith("readme"):
                continue
            for dependency in dependencies:
                if _skill_is_present((dependency,), content):
                    evidence.append(f"{path} configures {dependency}; configuration alone is not proof")
        for language in rule.get("languages", []):
            if str(language).casefold() in language_names:
                evidence.append(f"GitHub reports {language}; language totals alone are not proof")
        evidence.extend(_readme_evidence(contents, rule))
        strength = (
            "strong" if substantive_sources
            else "moderate" if any(_has_implementation_shape(content) for _, content in source_matches)
            else "weak" if evidence
            else None
        )
        results.append({"skill": skill, "detected": bool(evidence), "strength": strength, "evidence": evidence})
    return results


def _github_checks(base: str, commit_sha: str) -> dict[str, object]:
    def optional_request(url: str) -> object | None:
        try:
            return _github_request(url, settings.github_api_token)
        except HTTPException as error:
            return None

    check_runs_response = optional_request(f"{base}/commits/{commit_sha}/check-runs?per_page=100")
    status_response = optional_request(f"{base}/commits/{commit_sha}/status")
    if not isinstance(check_runs_response, dict) or not isinstance(status_response, dict):
        return {"status": "unavailable", "passed": 0, "total": 0}
    runs = check_runs_response.get("check_runs", [])
    if not isinstance(runs, list):
        return {"status": "unavailable", "passed": 0, "total": 0}
    run_total_value = check_runs_response.get("total_count", len(runs))
    status_total_value = status_response.get("total_count", 0)
    if (
        not isinstance(run_total_value, int)
        or isinstance(run_total_value, bool)
        or not isinstance(status_total_value, int)
        or isinstance(status_total_value, bool)
        or run_total_value < 0
        or status_total_value < 0
    ):
        return {"status": "unavailable", "passed": 0, "total": 0}
    run_total = run_total_value
    status_total = status_total_value
    if run_total > len(runs):
        return {"status": "unavailable", "passed": 0, "total": run_total + status_total}
    passed_runs = sum(
        isinstance(run, dict)
        and run.get("status") == "completed"
        and run.get("conclusion") == "success"
        for run in runs
    )
    pending_runs = any(isinstance(run, dict) and run.get("status") != "completed" for run in runs)
    state = status_response.get("state")
    passed_status = status_total == 0 or state == "success"
    pending_status = status_total > 0 and state == "pending"
    passed = passed_runs + (status_total if state == "success" else 0)
    total = run_total + status_total
    if not total:
        return {"status": "none", "passed": 0, "total": 0}
    if pending_runs or pending_status:
        return {"status": "pending", "passed": passed, "total": total}
    if passed_runs != run_total or not passed_status:
        return {"status": "failed", "passed": passed, "total": total}
    return {"status": "passed", "passed": passed, "total": total}


def _repo_analysis(
    repo_url: str,
    identity: GithubIdentity,
    target_skill: str | None = None,
) -> tuple[str, str, dict[str, object], object, list[dict[str, object]], dict[str, object], dict[str, object]]:
    owner, repo, canonical_url = _parse_repo_url(repo_url)
    if not _owner_matches(identity.login, owner):
        raise HTTPException(status_code=403, detail="Repository owner must match your linked GitHub login.")
    base = f"https://api.github.com/repos/{urllib.parse.quote(owner)}/{urllib.parse.quote(repo)}"
    repo_data = _github_request(base, settings.github_api_token)
    if not isinstance(repo_data, dict):
        raise HTTPException(status_code=502, detail="Invalid repository response from GitHub.")
    if bool(repo_data.get("fork")):
        raise HTTPException(status_code=400, detail="Forked repositories cannot be verified.")
    default_branch = repo_data.get("default_branch")
    if not isinstance(default_branch, str) or not default_branch:
        raise HTTPException(status_code=502, detail="GitHub did not report the repository default branch.")
    head = _github_request(
        f"{base}/commits/{urllib.parse.quote(default_branch, safe='')}",
        settings.github_api_token,
    )
    commit_sha = head.get("sha") if isinstance(head, dict) else None
    if not isinstance(commit_sha, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", commit_sha):
        raise HTTPException(status_code=502, detail="GitHub did not return a valid commit for the default branch.")
    languages = _github_request(f"{base}/languages", settings.github_api_token)
    tree = _github_request(f"{base}/git/trees/{commit_sha}?recursive=1", settings.github_api_token)
    checks = _github_checks(base, commit_sha)
    paths = _tree_paths(tree)
    tree_entries = tree.get("tree", []) if isinstance(tree, dict) and isinstance(tree.get("tree"), list) else []
    warnings: list[str] = []
    if (isinstance(tree, dict) and tree.get("truncated")) or len(tree_entries) > MAX_TREE_ENTRIES:
        warnings.append("GitHub returned an incomplete file list. This repository cannot be verified until the scan is complete.")
    candidates = _content_paths(paths, target_skill)
    if len(candidates) > MAX_ANALYSIS_FILES:
        warnings.append(f"The repository has more than {MAX_ANALYSIS_FILES} relevant files. Only a partial scan was possible; verification is disabled.")

    contents: dict[str, str] = {}
    total_bytes = 0
    for path in candidates[:MAX_ANALYSIS_FILES]:
        try:
            payload = _github_request(
                f"{base}/contents/{urllib.parse.quote(path, safe='/')}?ref={urllib.parse.quote(commit_sha)}",
                settings.github_api_token,
            )
        except HTTPException as error:
            if error.status_code != 404:
                raise
            warnings.append(f"{path} could not be read; the scan is incomplete.")
            continue
        content = _decode_content(payload)
        if content is None:
            warnings.append(f"{path} could not be read within the inspection limits; the scan is incomplete.")
            continue
        encoded_size = len(content.encode("utf-8"))
        if total_bytes + encoded_size > MAX_ANALYSIS_BYTES:
            warnings.append("The repository exceeded the total source inspection limit; the scan is incomplete.")
            break
        total_bytes += encoded_size
        contents[path] = content

    source_files_examined = sum(_extension(path) in SOURCE_EXTENSIONS for path in contents)
    if not source_files_examined:
        warnings.append("No supported source files were inspected.")
    scan = {
        "complete": not warnings,
        "filesDiscovered": len(candidates),
        "filesExamined": len(contents),
        "sourceFilesExamined": source_files_examined,
        "warnings": warnings,
    }
    return canonical_url, commit_sha, repo_data, languages, _analyze_evidence(paths, contents, languages, checks), scan, checks


@router.post("/github/analyze")
def analyze_github(input: GithubAnalyze, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    _rate_limit(user.id, "github-analyze", 5)
    student_id = _student_id(user)
    identity = db.get(GithubIdentity, user.id)
    if identity is None:
        raise HTTPException(status_code=400, detail="Sign in with GitHub first.")
    canonical_url, commit_sha, _, languages, skills, scan, checks = _repo_analysis(input.repo_url, identity)
    eligible = [item["skill"] for item in skills if item["detected"] and item["strength"] == "strong"]
    stored = db.scalars(select(Verification).where(
        Verification.student_id == student_id,
        Verification.method == "github",
        Verification.detail == _github_verification_detail(canonical_url, commit_sha),
    )).all()
    stored_skills = {row.skill for row in stored if row.skill}
    verified = [item["skill"] for item in skills if scan["complete"] and item["strength"] == "strong" and item["skill"] in stored_skills]
    return {
        "repo_url": canonical_url,
        "commit_sha": commit_sha,
        "languages": languages,
        "skills": skills,
        "eligible": eligible,
        "verified": verified,
        "scan": scan,
        "checks": checks,
    }


@router.post("/github/verify")
def verify_github(input: GithubVerify, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    _rate_limit(user.id, "github-verify", 5)
    student_id = _student_id(user)
    skill = _check_skill(input.skill)
    if skill not in TECHNICAL_SKILLS:
        raise HTTPException(status_code=400, detail="GitHub verification is unavailable for this skill.")
    identity = db.get(GithubIdentity, user.id)
    if identity is None:
        raise HTTPException(status_code=400, detail="Sign in with GitHub first.")
    canonical_url, commit_sha, _, _, skills, scan, checks = _repo_analysis(input.repo_url, identity, skill)
    skill_result = next(item for item in skills if item["skill"] == skill)
    passed = bool(scan["complete"] and skill_result["strength"] == "strong")
    if passed:
        repo_detail_prefix = f"{canonical_url}{GITHUB_VERIFICATION_DETAIL_PREFIX}"
        reused = db.scalar(select(Verification).where(
            Verification.skill == skill,
            or_(
                Verification.detail.in_((canonical_url, f"{canonical_url}#source-tests-v2")),
                Verification.detail.startswith(repo_detail_prefix, autoescape=True),
            ),
            Verification.student_id != student_id,
        ))
        if reused:
            raise HTTPException(status_code=409, detail="This repository was already used for this skill by another account.")
        verification = db.scalar(select(Verification).where(Verification.student_id == student_id, Verification.skill == skill))
        if verification is None:
            verification = Verification(student_id=student_id, skill=skill)
            db.add(verification)
        verification.method = "github"
        verification.detail = _github_verification_detail(canonical_url, commit_sha)
        verification.verified_at = datetime.utcnow()
        db.commit()
    return {
        "passed": passed,
        "skill": skill,
        "commit_sha": commit_sha,
        "detected": skill_result["detected"],
        "strength": skill_result["strength"],
        "evidence": skill_result["evidence"],
        "scan": scan,
        "checks": checks,
    }
