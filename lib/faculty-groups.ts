export type FacultyGroupAssignment = {
  branch: string
  year: number
  section: string
}

export const FACULTY_GROUP_SCOPE_SQL = `(
  NOT EXISTS (
    SELECT 1 FROM faculty_group_assignments assigned
    WHERE assigned.faculty_id = @facultyId
  )
  OR EXISTS (
    SELECT 1
    FROM faculty_group_assignments assigned
    WHERE assigned.faculty_id = @facultyId
      AND assigned.year = s.year
      AND assigned.section_name = s.section
      AND (
        assigned.branch_code = s.branch
        OR EXISTS (
          SELECT 1 FROM departments assigned_department
          WHERE assigned_department.id = s.department_id
            AND assigned_department.code = assigned.branch_code
        )
      )
  )
)`

export function formatFacultyGroup(group: FacultyGroupAssignment) {
  return `${group.branch} · Year ${group.year} · ${group.section}`
}

export function parseFacultyGroup(value: string): FacultyGroupAssignment | null {
  const [branch, yearText, ...sectionParts] = value.split(' · ')
  const yearMatch = /^Year ([1-4])$/.exec(yearText ?? '')
  const section = sectionParts.join(' · ')
  if (!branch || !yearMatch || !section) return null
  return { branch, year: Number(yearMatch[1]), section }
}
