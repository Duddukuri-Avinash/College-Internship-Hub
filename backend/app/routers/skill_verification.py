from __future__ import annotations

from datetime import datetime, timedelta
from threading import Lock

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import RoadmapSnapshot, User, Verification
from app.routers.auth import current_user
from app.skill_catalog import SKILLS

router = APIRouter()
GITHUB_VERIFICATION_DETAIL_PREFIX = "#source-tests-v2:"
_rate_lock = Lock()
_rate_hits: dict[tuple[int, str], list[datetime]] = {}


def _student_id(user: User) -> int:
    if user.student is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Skill verification is available to students only.",
        )
    return user.student.id


def _check_skill(skill: str, db: Session | None = None) -> str:
    value = skill.strip()
    roadmap_skills: set[str] = set()
    if db is not None:
        latest_snapshot = db.scalar(
            select(RoadmapSnapshot)
            .where(RoadmapSnapshot.market == settings.roadmap_market)
            .order_by(RoadmapSnapshot.month.desc())
            .limit(1)
        )
        if latest_snapshot:
            roadmap_skills = {
                str(step.get("skill", ""))
                for roadmap in latest_snapshot.roadmaps
                for step in roadmap.get("steps", [])
                if isinstance(step, dict)
            }
    if value not in SKILLS and value not in roadmap_skills:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown skill.")
    return value


def _rate_limit(user_id: int, action: str, limit: int = 10) -> None:
    now = datetime.utcnow()
    key = (user_id, action)
    with _rate_lock:
        hits = [hit for hit in _rate_hits.get(key, []) if now - hit < timedelta(minutes=1)]
        if len(hits) >= limit:
            raise HTTPException(status_code=429, detail="Too many requests. Try again shortly.")
        hits.append(now)
        _rate_hits[key] = hits


def github_checks_pass(checks: list[dict[str, object]]) -> bool:
    return all(bool(item["passed"]) for item in checks[:3]) and sum(bool(item["passed"]) for item in checks[3:]) / 4 >= 0.75


@router.get("/verifications")
def get_verifications(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    student_id = _student_id(user)
    rows = db.scalars(
        select(Verification).where(
            Verification.student_id == student_id,
            Verification.skill.is_not(None),
        )
    ).all()
    rows = [
        row for row in rows
        if row.method != "quiz"
        and (row.method != "github" or (row.detail and GITHUB_VERIFICATION_DETAIL_PREFIX in row.detail))
    ]
    return {
        "verifications": [
            {
                "skill": row.skill,
                "method": row.method,
                "detail": row.detail,
                "verifiedAt": row.verified_at.isoformat() if row.verified_at else None,
            }
            for row in rows
        ]
    }
