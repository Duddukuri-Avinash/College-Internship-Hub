'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { ArrowRight, Check, Circle, Download, FileText, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Bar, PageHeader, Panel, selectClass } from '@/components/shared'
import { Field, TagInput } from '@/components/student/form-bits'
import { branches as defaultBranches } from '@/lib/branches'
import type { View } from '@/components/app-shell'
import { cn } from '@/lib/utils'
import { useStudentAccount } from '@/components/student/student-account-provider'
import { extractResumeSkills } from '@/lib/resume-skills'
import { DEFAULT_STUDENT_ACTIVITIES, type StudentActivityCategory } from '@/lib/student-activities'

const DOMAINS = ['Data Analytics', 'Data Science / ML', 'Web Development', 'Software Engineering', 'Cloud / DevOps', 'Cybersecurity', 'Embedded / IoT', 'Core Engineering']
const ACCEPTED = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']

type Form = {
  branch: string
  year: string
  section: string
  cgpa: string
  skills: string[]
  languages: string[]
  tools: string[]
  certifications: string[]
  linkedin: string
  github: string
  domain: string
  mode: string
  location: string
  dob: string
  gender: string
  address: string
  resume: string
  about: string
  activityCategories: StudentActivityCategory[]
  activityNames: string[]
  education: { level: string; institution: string; period: string; score: string }[]
  projects: { title: string; summary: string; tech: string[]; url: string }[]
  achievements: string[]
}

const empty: Form = { branch: '', year: '', section: '', cgpa: '', skills: [], languages: [], tools: [], certifications: [], linkedin: '', github: '', domain: '', mode: '', location: '', dob: '', gender: '', address: '', resume: '', about: '', activityCategories: [], activityNames: [], education: [], projects: [], achievements: [] }

export function Onboarding({ navigate, firstLogin, name }: { navigate: (v: View) => void; firstLogin: boolean; name?: string }) {
  const { account, resume: savedResume, loading, updateStudentDetails, uploadResume } = useStudentAccount()
  const [f, setF] = useState<Form>(empty)
  const [academicOptions, setAcademicOptions] = useState({
    branches: defaultBranches,
    sections: defaultBranches.flatMap(({ code }) => [1, 2, 3, 4].flatMap((year) => ['A', 'B', 'C', 'D'].map((section) => ({ branch: code, year, name: section })))),
    years: [1, 2, 3, 4],
  })
  const [saving, setSaving] = useState(false)
  const initialized = useRef(false)
  useEffect(() => {
    let active = true
    void fetch('/api/academic-options', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Could not load academic options.')
        return result as typeof academicOptions
      })
      .then((result) => {
        if (active) setAcademicOptions(result)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load academic options.')
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!account || initialized.current) return
    initialized.current = true
    setF((current) => ({
      ...current,
      branch: account.branch === 'Unassigned' ? '' : account.branch,
      year: account.year > 0 ? String(account.year) : '',
      section: account.section === 'Unassigned' ? '' : account.section,
      cgpa: account.cgpa == null ? '' : String(account.cgpa),
      skills: account.skills,
      languages: account.languages,
      tools: account.tools,
      certifications: account.certifications,
      linkedin: account.linkedin,
      github: account.github,
      domain: account.domain,
      mode: account.mode,
      location: account.location,
      dob: account.dob,
      gender: account.gender,
      address: account.address,
      resume: savedResume?.fileName ?? current.resume,
      about: account.about ?? '',
      activityCategories: account.activityInterests.categories,
      activityNames: account.activityInterests.activityNames,
      education: (account.portfolioEducation ?? []).map((item) => ({ ...item })),
      projects: (account.portfolioProjects ?? []).map((item) => ({ ...item, url: item.url ?? '', tech: [...item.tech] })),
      achievements: account.portfolioAchievements ?? [],
    }))
  }, [account, savedResume])
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))

  const checklist = useMemo(
    () => [
      { label: 'Branch, year and section', done: !!(f.branch && f.year && f.section) },
      { label: 'Skills', done: f.skills.length > 0 },
      { label: 'Programming languages', done: f.languages.length > 0 },
      { label: 'Tools', done: f.tools.length > 0 },
      { label: 'Certifications', done: f.certifications.length > 0 },
      { label: 'LinkedIn and GitHub', done: !!(f.linkedin.trim() && f.github.trim()) },
      { label: 'Internship preferences', done: !!(f.domain && f.mode && f.location.trim()) },
      { label: 'Resume', done: !!f.resume },
    ],
    [f],
  )
  const doneCount = checklist.filter((c) => c.done).length
  const pct = Math.round((doneCount / checklist.length) * 100)

  async function onResume(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!ACCEPTED.includes(file.type)) return void toast.error('Please upload a PDF or DOCX file')
    if (file.size > 5 * 1024 * 1024) return void toast.error('File is too large. Maximum size is 5 MB')
    try {
      await uploadResume(file)
      set('resume', file.name)
      const detectedSkills = await extractResumeSkills(file)
      if (detectedSkills.length) {
        setF((current) => ({ ...current, resume: file.name, skills: [...new Set([...current.skills, ...detectedSkills])] }))
        toast.success(`Resume uploaded. Detected ${detectedSkills.length} skill${detectedSkills.length === 1 ? '' : 's'}; review and save them below.`)
      } else {
        toast.success('Resume uploaded. No recognized skills were found; enter them manually below.')
      }
    } catch (error) {
      console.error('Unable to upload resume:', error)
      toast.error(error instanceof Error ? `Resume uploaded, but skill detection failed: ${error.message}` : 'Resume uploaded, but skill detection failed.')
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const educationRows = f.education.filter((item) => item.level || item.institution || item.period || item.score)
      if (educationRows.some((item) => !item.level.trim() || !item.institution.trim() || !item.period.trim() || !item.score.trim())) {
        throw new Error('Complete the qualification, institution, period, and score for each education record.')
      }
      const portfolioEducation = educationRows.map((item) => ({
        level: item.level.trim(),
        institution: item.institution.trim(),
        period: item.period.trim(),
        score: item.score.trim(),
      }))

      const projectRows = f.projects.filter((item) => item.title.trim() || item.summary.trim() || item.tech.length || item.url.trim())
      if (projectRows.some((item) => !item.title.trim() || !item.summary.trim())) {
        throw new Error('Enter a title and summary for each project.')
      }
      if (projectRows.some((item) => {
        if (!item.url.trim()) return false
        try {
          return !['http:', 'https:'].includes(new URL(item.url.trim()).protocol)
        } catch {
          return true
        }
      })) {
        throw new Error('Project links must be valid URLs starting with http:// or https://.')
      }
      const portfolioProjects = projectRows.map((item) => ({
        title: item.title.trim(),
        summary: item.summary.trim(),
        tech: item.tech,
        url: item.url.trim(),
      }))
      await updateStudentDetails({
        branch: f.branch,
        year: Number(f.year),
        section: f.section,
        cgpa: f.cgpa === '' ? null : Number(f.cgpa),
        skills: f.skills,
        languages: f.languages,
        tools: f.tools,
        certifications: f.certifications,
        linkedin: f.linkedin,
        github: f.github,
        domain: f.domain,
        mode: f.mode,
        location: f.location,
        dob: f.dob,
        gender: f.gender,
        address: f.address,
        about: f.about,
        activityInterests: { categories: f.activityCategories, activityNames: f.activityNames },
        portfolioEducation,
        portfolioProjects,
        portfolioAchievements: f.achievements,
      })
      toast.success('Profile details saved to SQL Server.')
      navigate(f.resume ? { name: 'resume-analysis' } : { name: 'student-dashboard' })
    } catch (error) {
      console.error('Unable to save student academic details:', error)
      toast.error(error instanceof Error ? error.message : 'Unable to save academic details.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader
        title={firstLogin ? `Welcome${name ? `, ${name.split(' ')[0]}` : ''}. Set up your profile` : 'Edit Profile'}
        description="Your profile details, skills, links, preferences, and resume are saved to your student account."
      />

      {firstLogin && (
        <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-accent p-4 text-sm">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-pretty text-accent-foreground">Enter your details and save them to your student account.</p>
        </div>
      )}

      <form onSubmit={save} className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Panel title="Personal details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date of birth" htmlFor="ob-dob">
                <Input
                  id="ob-dob"
                  type="date"
                  max={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)}
                  value={f.dob}
                  onChange={(e) => set('dob', e.target.value)}
                />
              </Field>
              <Field label="Gender" htmlFor="ob-gender">
                <Input
                  id="ob-gender"
                  value={f.gender}
                  maxLength={20}
                  onChange={(e) => set('gender', e.target.value)}
                  placeholder="Enter your gender"
                />
              </Field>
              <Field label="Address" htmlFor="ob-address" className="sm:col-span-2">
                <textarea
                  id="ob-address"
                  value={f.address}
                  maxLength={1000}
                  onChange={(e) => set('address', e.target.value)}
                  placeholder="Enter your address"
                  rows={3}
                  className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </Field>
            </div>
          </Panel>

          <Panel title="About">
            <Field label="Profile summary" htmlFor="ob-about">
              <textarea
                id="ob-about"
                value={f.about}
                maxLength={5000}
                onChange={(e) => set('about', e.target.value)}
                placeholder="Write a short summary of your background and goals."
                rows={4}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </Field>
          </Panel>

          <Panel title="Activity notification interests">
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Choose categories and activity names you care about. New matching activities and important updates will notify you; all students can still browse every post.
              </p>
              <fieldset className="flex flex-wrap gap-4">
                <legend className="mb-2 text-sm font-medium">Categories</legend>
                {(['sports', 'cultural'] as const).map((category) => (
                  <label key={category} className="flex items-center gap-2 text-sm capitalize">
                    <input
                      type="checkbox"
                      checked={f.activityCategories.includes(category)}
                      onChange={(event) => set(
                        'activityCategories',
                        event.target.checked
                          ? [...f.activityCategories, category]
                          : f.activityCategories.filter((item) => item !== category),
                      )}
                    />
                    {category}
                  </label>
                ))}
              </fieldset>
              <Field
                label="Specific activities"
                htmlFor="ob-activity-interests"
                hint="Add any number of interests, including custom sports or cultural activities."
              >
                <TagInput
                  id="ob-activity-interests"
                  value={f.activityNames}
                  onChange={(value) => set('activityNames', value)}
                  placeholder="e.g. Cricket, Singing, or a custom activity"
                  suggestions={[...DEFAULT_STUDENT_ACTIVITIES.sports, ...DEFAULT_STUDENT_ACTIVITIES.cultural]}
                />
              </Field>
            </div>
          </Panel>

          <Panel title="Education & projects">
            <div className="grid gap-4">
              <section className="flex flex-col gap-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium">Education</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Add school, intermediate, or college qualifications.</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={f.education.length >= 20} onClick={() => set('education', [...f.education, { level: '', institution: '', period: '', score: '' }])}>
                    <Plus /> Add education
                  </Button>
                </div>
                {f.education.map((item, index) => (
                  <div key={`education-${index}`} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                    <Field label="Qualification" htmlFor={`ob-education-level-${index}`}>
                      <Input id={`ob-education-level-${index}`} value={item.level} placeholder="e.g. B.Tech" onChange={(e) => set('education', f.education.map((row, i) => i === index ? { ...row, level: e.target.value } : row))} />
                    </Field>
                    <Field label="Institution" htmlFor={`ob-education-institution-${index}`}>
                      <Input id={`ob-education-institution-${index}`} value={item.institution} placeholder="School or college name" onChange={(e) => set('education', f.education.map((row, i) => i === index ? { ...row, institution: e.target.value } : row))} />
                    </Field>
                    <Field label="Period" htmlFor={`ob-education-period-${index}`}>
                      <Input id={`ob-education-period-${index}`} value={item.period} placeholder="e.g. 2023–2027" onChange={(e) => set('education', f.education.map((row, i) => i === index ? { ...row, period: e.target.value } : row))} />
                    </Field>
                    <div className="flex items-end gap-2">
                      <Field label="Score" htmlFor={`ob-education-score-${index}`} className="flex-1">
                        <Input id={`ob-education-score-${index}`} value={item.score} placeholder="e.g. 8.5 CGPA" onChange={(e) => set('education', f.education.map((row, i) => i === index ? { ...row, score: e.target.value } : row))} />
                      </Field>
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove education record" onClick={() => set('education', f.education.filter((_, i) => i !== index))}><Trash2 /></Button>
                    </div>
                  </div>
                ))}
              </section>

              <section className="flex flex-col gap-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium">Projects</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Add a project card with its title, a short summary, and technology tags.</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={f.projects.length >= 50} onClick={() => set('projects', [...f.projects, { title: '', summary: '', tech: [], url: '' }])}>
                    <Plus /> Add project
                  </Button>
                </div>
                {f.projects.map((item, index) => (
                  <div key={`project-${index}`} className="flex flex-col gap-3 rounded-lg border p-3">
                    <div className="flex items-start gap-2">
                      <Field label="Project title" htmlFor={`ob-project-title-${index}`} className="flex-1">
                        <Input id={`ob-project-title-${index}`} value={item.title} placeholder="e.g. Student attendance app" onChange={(e) => set('projects', f.projects.map((row, i) => i === index ? { ...row, title: e.target.value } : row))} />
                      </Field>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Remove project ${item.title || index + 1}`} onClick={() => set('projects', f.projects.filter((_, i) => i !== index))}><Trash2 /></Button>
                    </div>
                    <Field label="Project summary" htmlFor={`ob-project-summary-${index}`}>
                      <textarea id={`ob-project-summary-${index}`} value={item.summary} maxLength={1000} rows={3} placeholder="What does it do, and what was your contribution?" onChange={(e) => set('projects', f.projects.map((row, i) => i === index ? { ...row, summary: e.target.value } : row))} className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
                    </Field>
                    <Field label="Project link (GitHub or demo)" htmlFor={`ob-project-url-${index}`} hint="Optional. Use a public repository or working demo URL.">
                      <Input id={`ob-project-url-${index}`} value={item.url} maxLength={500} placeholder="https://github.com/your-name/project" onChange={(e) => set('projects', f.projects.map((row, i) => i === index ? { ...row, url: e.target.value } : row))} />
                    </Field>
                    <Field label="Technologies used" htmlFor={`ob-project-tech-${index}`} hint="Type a technology and press Enter to add it.">
                      <TagInput id={`ob-project-tech-${index}`} value={item.tech} onChange={(tech) => set('projects', f.projects.map((row, i) => i === index ? { ...row, tech } : row))} placeholder="e.g. React, Python, SQL" />
                    </Field>
                  </div>
                ))}
              </section>

              <Field label="Achievements" htmlFor="ob-achievements">
                <TagInput id="ob-achievements" value={f.achievements} onChange={(v) => set('achievements', v)} placeholder="Add an achievement" />
              </Field>
            </div>
          </Panel>

          <Panel title="Academic details">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Branch" htmlFor="ob-branch">
                <select id="ob-branch" className={selectClass} value={f.branch} onChange={(e) => set('branch', e.target.value)} required disabled={loading}>
                  <option value="">Select</option>
                  {academicOptions.branches.map((branch) => (
                    <option key={branch.code} value={branch.code}>{branch.name}</option>
                  ))}
                  {f.branch && !academicOptions.branches.some((branch) => branch.code === f.branch) && (
                    <option value={f.branch}>{f.branch} (archived)</option>
                  )}
                </select>
              </Field>
              <Field label="Year" htmlFor="ob-year">
                <select id="ob-year" className={selectClass} value={f.year} onChange={(e) => set('year', e.target.value)} required>
                  <option value="">Select</option>
                  {academicOptions.years.map((y) => (
                    <option key={y} value={y}>
                      Year {y}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Section" htmlFor="ob-section">
                <select id="ob-section" className={selectClass} value={f.section} onChange={(e) => set('section', e.target.value)} required>
                  <option value="">Select</option>
                  {academicOptions.sections
                    .filter((section) => section.branch === f.branch && section.year === Number(f.year))
                    .map((section) => (
                    <option key={section.name}>{section.name}</option>
                  ))}
                  {f.section && !academicOptions.sections.some((section) => section.branch === f.branch && section.year === Number(f.year) && section.name === f.section) && (
                    <option value={f.section}>{f.section} (archived)</option>
                  )}
                </select>
              </Field>
              <Field label="CGPA" htmlFor="ob-cgpa" hint="Enter a value from 0 to 10.">
                <Input id="ob-cgpa" type="number" min="0" max="10" step="0.01" inputMode="decimal" value={f.cgpa ?? ''} onChange={(e) => set('cgpa', e.target.value)} placeholder="e.g. 8.25" className="h-9" />
              </Field>
            </div>
          </Panel>

          <Panel title="Skills & credentials">
            <div className="flex flex-col gap-4">
              <Field label="Skills" htmlFor="ob-skills" hint="Press Enter or comma to add.">
                <TagInput id="ob-skills" value={f.skills} onChange={(v) => set('skills', v)} placeholder="e.g. Data Analysis" suggestions={['Data Analysis', 'Machine Learning', 'Problem Solving', 'REST APIs', 'Statistics']} />
              </Field>
              <Field label="Programming languages" htmlFor="ob-langs">
                <TagInput id="ob-langs" value={f.languages} onChange={(v) => set('languages', v)} placeholder="e.g. Python" suggestions={['Python', 'Java', 'C++', 'JavaScript', 'SQL', 'R']} />
              </Field>
              <Field label="Tools" htmlFor="ob-tools">
                <TagInput id="ob-tools" value={f.tools} onChange={(v) => set('tools', v)} placeholder="e.g. Git" suggestions={['Git', 'Power BI', 'Excel', 'Docker', 'VS Code', 'Jupyter']} />
              </Field>
              <Field label="Certifications" htmlFor="ob-certs">
                <TagInput id="ob-certs" value={f.certifications} onChange={(v) => set('certifications', v)} placeholder="e.g. NPTEL Python for Data Science" />
              </Field>
            </div>
          </Panel>

          <Panel title="Links">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="LinkedIn" htmlFor="ob-li">
                <Input id="ob-li" value={f.linkedin} onChange={(e) => set('linkedin', e.target.value)} placeholder="linkedin.com/in/your-name" className="h-9" />
              </Field>
              <Field label="GitHub" htmlFor="ob-gh">
                <Input id="ob-gh" value={f.github} onChange={(e) => set('github', e.target.value)} placeholder="github.com/your-handle" className="h-9" />
              </Field>
            </div>
          </Panel>

          <Panel title="Internship preferences">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Preferred domain" htmlFor="ob-domain">
                <select id="ob-domain" className={selectClass} value={f.domain} onChange={(e) => set('domain', e.target.value)}>
                  <option value="">Select</option>
                  {DOMAINS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </Field>
              <Field label="Mode" htmlFor="ob-mode">
                <select id="ob-mode" className={selectClass} value={f.mode} onChange={(e) => set('mode', e.target.value)}>
                  <option value="">Select</option>
                  <option>Remote</option>
                  <option>On-site</option>
                  <option>Hybrid</option>
                </select>
              </Field>
              <Field label="Preferred location" htmlFor="ob-loc">
                <Input id="ob-loc" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Hyderabad" className="h-9" />
              </Field>
            </div>
          </Panel>

          <Panel title="Resume">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 px-4 py-8 text-center transition-colors hover:border-primary/50 hover:bg-accent/50">
              {f.resume ? <FileText className="size-8 text-primary" aria-hidden="true" /> : <Upload className="size-8 text-muted-foreground" aria-hidden="true" />}
              <span className="text-sm font-medium">{f.resume || 'Upload your resume'}</span>
              <span className="text-xs text-muted-foreground">{f.resume ? 'Click to replace file' : 'PDF or DOCX, up to 5 MB'}</span>
              <input type="file" accept=".pdf,.docx" className="sr-only" aria-label="Upload resume" onChange={(event) => { void onResume(event) }} />
            </label>
          </Panel>
        </div>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <Panel title="Profile completion">
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold tabular-nums" aria-live="polite">
                {pct}%
              </span>
              <span className="text-xs text-muted-foreground">
                {doneCount} of {checklist.length} sections
              </span>
            </div>
            <Bar value={pct} tone={pct === 100 ? 'success' : 'primary'} className="mt-3" />
            <ul className="mt-4 flex flex-col gap-2">
              {checklist.map((c) => (
                <li key={c.label} className={cn('flex items-center gap-2 text-sm', c.done ? 'text-foreground' : 'text-muted-foreground')}>
                  {c.done ? <Check className="size-4 text-success" aria-hidden="true" /> : <Circle className="size-4" aria-hidden="true" />}
                  {c.label}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-2">
              <Button type="submit" className="w-full" disabled={saving || loading}>
                {saving ? 'Saving…' : firstLogin ? 'Save & continue' : 'Save changes'} <ArrowRight />
              </Button>
              {firstLogin && (
                <Button type="button" variant="ghost" className="w-full" onClick={() => navigate({ name: 'student-dashboard' })}>
                  Skip for now
                </Button>
              )}
            </div>
          </Panel>
        </div>
      </form>
    </>
  )
}
