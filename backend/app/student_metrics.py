def profile_completion(
    *,
    branch: str,
    year: int,
    section: str | None,
    skills: list[str],
    languages: list[str],
    tools: list[str],
    certifications: list[str],
    linkedin: str | None,
    github: str | None,
    domain: str | None,
    mode: str | None,
    location: str | None,
    has_resume: bool,
) -> int:
    sections = [
        branch != "Unassigned" and year > 0 and section not in (None, "Unassigned"),
        bool(skills),
        bool(languages),
        bool(tools),
        bool(certifications),
        bool(linkedin and github),
        bool(domain and mode and location),
        has_resume,
    ]
    return int(sum(sections) * 100 / len(sections) + 0.5)


def internship_readiness(
    *,
    skills: list[str],
    languages: list[str],
    tools: list[str],
    certifications: list[str],
    linkedin: str | None,
    github: str | None,
    domain: str | None,
    mode: str | None,
    location: str | None,
    has_resume: bool,
) -> int:
    signals = [
        bool(skills),
        bool(languages),
        bool(tools),
        bool(certifications),
        bool(linkedin and github),
        bool(domain and mode and location),
        has_resume,
    ]
    return int(sum(signals) * 100 / len(signals) + 0.5)
