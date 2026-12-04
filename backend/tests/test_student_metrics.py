from app.student_metrics import internship_readiness, profile_completion


def test_profile_completion_is_calculated_from_saved_details_and_resume() -> None:
    assert profile_completion(
        branch="CSE",
        year=3,
        section="A",
        skills=["Python"],
        languages=[],
        tools=[],
        certifications=[],
        linkedin=None,
        github=None,
        domain=None,
        mode=None,
        location=None,
        has_resume=False,
    ) == 25


def test_internship_readiness_is_calculated_without_storing_a_score() -> None:
    assert internship_readiness(
        skills=["Python"],
        languages=[],
        tools=[],
        certifications=[],
        linkedin=None,
        github=None,
        domain=None,
        mode=None,
        location=None,
        has_resume=False,
    ) == 14
