import { randomUUID } from 'node:crypto'
import { Buffer } from 'node:buffer'

import { NextResponse, type NextRequest } from 'next/server'
import { SignJWT, jwtVerify } from 'jose'
import { z } from 'zod'

import evidenceRulesData from '@/lib/server/skill-evidence.json'
import { authenticate, signingKey, type CurrentUser } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { getRoadmapSkills, isTechnicalSkill, rateLimit, studentId, checkSkill } from '@/lib/server/skill-verification'

const stateCookieName = 'internhub_github_oauth_state'
const maxTreeEntries = 5000
const maxFileBytes = 100 * 1024
const maxAnalysisFiles = 100
const maxAnalysisBytes = 4 * 1024 * 1024
const githubVerificationVersion = '#source-tests-v2:'
const sourceExtensions = new Set([
  '.c', '.cc', '.cpp', '.cs', '.cxx', '.dart', '.ex', '.exs', '.fs', '.fsx',
  '.go', '.graphql', '.h', '.hpp', '.hs', '.html', '.java', '.js', '.jsx', '.kt',
  '.kts', '.lua', '.m', '.mjs', '.mm', '.php', '.pl', '.py', '.r', '.rb', '.rs',
  '.scala', '.scss', '.sh', '.sql', '.swift', '.tf', '.ts', '.tsx', '.vue',
])
const analyzeSchema = z.object({ repo_url: z.string().min(1).max(300) })
const verifySchema = z.object({
  skill: z.string().min(1).max(120),
  repo_url: z.string().url().max(300),
})

type GithubIdentity = { github_id: string; login: string }
type EvidenceStrength = 'strong' | 'moderate' | 'weak' | null
type GithubChecks = { status: 'passed' | 'failed' | 'pending' | 'none' | 'unavailable'; passed: number; total: number }
type EvidenceRule = {
  languages?: string[]
  file_names?: string[]
  extensions?: string[]
  dependency_names?: string[]
  readme_keywords?: string[]
}
type SkillEvidence = { skill: string; detected: boolean; strength: EvidenceStrength; evidence: string[] }
type RepositoryScan = {
  complete: boolean
  filesDiscovered: number
  filesExamined: number
  sourceFilesExamined: number
  warnings: string[]
}
type RepoAnalysis = {
  repo_url: string
  commit_sha: string
  languages: Record<string, number>
  skills: SkillEvidence[]
  scan: RepositoryScan
  checks: GithubChecks
  auth_warning?: string
}

class GitHubTokenRejectedError extends ApiError {
  constructor() {
    super('GitHub rejected the authentication token. Check GITHUB_API_TOKEN or reconnect GitHub.', 503)
  }
}

function frontendUrl(): string {
  return process.env.FRONTEND_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
}

function githubRedirectUri(): string | undefined {
  return process.env.GITHUB_OAUTH_REDIRECT_URI ?? process.env.GITHUB_REDIRECT_URI
}

function requireGithubConfig() {
  const clientId = process.env.GITHUB_CLIENT_ID
  const redirectUri = githubRedirectUri()
  if (!clientId || !process.env.GITHUB_CLIENT_SECRET || !redirectUri) {
    throw new ApiError('GitHub sign-in is not configured.', 503)
  }
  return { clientId, clientSecret: process.env.GITHUB_CLIENT_SECRET, redirectUri }
}

function redirectToFrontend(message: string) {
  return NextResponse.redirect(`${frontendUrl()}/?github=${encodeURIComponent(message)}`)
}

function clearOAuthState(response: NextResponse) {
  response.cookies.set(stateCookieName, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/github/callback',
    maxAge: 0,
  })
  return response
}

async function startGithubLogin(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Skill verification is available to students only.', 403)
  }
  const config = requireGithubConfig()
  const nonce = randomUUID()
  const state = await new SignJWT({ nonce })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuer('internhub')
    .setAudience('github-oauth')
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(signingKey())
  const authorizationUrl = new URL('https://github.com/login/oauth/authorize')
  authorizationUrl.searchParams.set('client_id', config.clientId)
  authorizationUrl.searchParams.set('redirect_uri', config.redirectUri)
  authorizationUrl.searchParams.set('state', state)

  const response = NextResponse.redirect(authorizationUrl)
  response.cookies.set(stateCookieName, nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/github/callback',
    maxAge: 10 * 60,
  })
  return response
}

async function exchangeGithubCode(code: string) {
  const config = requireGithubConfig()
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    redirect_uri: config.redirectUri,
  })
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  let result: { access_token?: string; error?: string; error_description?: string }
  try {
    result = await response.json() as typeof result
  } catch {
    throw new ApiError('GitHub sign-in failed during token exchange.', 502)
  }
  if (!response.ok || !result.access_token) {
    const detail = result.error_description ?? result.error
    throw new ApiError(detail ? `GitHub token exchange failed: ${detail}` : 'GitHub did not return an access token.', 400)
  }
  return result.access_token
}

async function githubApi(url: string, token?: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'InternHub',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
  } catch (error) {
    console.error('GitHub API request failed:', error)
    throw new ApiError('GitHub could not be reached.', 502)
  }
  if (response.status === 404) {
    throw new ApiError('GitHub repository or README was not found, or the token cannot access it.', 404)
  }
  if (response.status === 401) {
    throw new GitHubTokenRejectedError()
  }
  if (response.status === 403) {
    const retryAfter = Number(response.headers.get('retry-after'))
    const rateLimitReached = response.headers.get('x-ratelimit-remaining') === '0'
      || response.headers.has('retry-after')
    if (rateLimitReached) {
      const retryMessage = Number.isFinite(retryAfter) && retryAfter > 0
        ? ` Try again in about ${Math.ceil(retryAfter / 60)} minute(s).`
        : ' Try again after the rate limit resets.'
      const tokenMessage = token
        ? ' Check the GITHUB_API_TOKEN quota.'
        : ' Configure GITHUB_API_TOKEN to increase the unauthenticated limit.'
      throw new ApiError(`GitHub API rate limit reached.${tokenMessage}${retryMessage}`, 503)
    }
    throw new ApiError('GitHub denied access. Check GITHUB_API_TOKEN permissions and repository access.', 503)
  }
  if (!response.ok) throw new ApiError('GitHub returned an error.', 502)
  try {
    return await response.json()
  } catch {
    throw new ApiError('GitHub returned an invalid response.', 502)
  }
}

async function githubChecks(base: string, commitSha: string, token?: string): Promise<GithubChecks> {
  const optionalGithubApi = async (url: string): Promise<unknown | null> => {
    try {
      return await githubApi(url, token)
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      return null
    }
  }
  const [checkRunsResponse, statusResponse] = await Promise.all([
    optionalGithubApi(`${base}/commits/${commitSha}/check-runs?per_page=100`),
    optionalGithubApi(`${base}/commits/${commitSha}/status`),
  ])
  if (!checkRunsResponse || !statusResponse) return { status: 'unavailable', passed: 0, total: 0 }
  const checkRuns = checkRunsResponse as { total_count?: number; check_runs?: { status?: string; conclusion?: string | null }[] }
  const combined = statusResponse as { state?: string; total_count?: number }
  if (!Array.isArray(checkRuns.check_runs)) return { status: 'unavailable', passed: 0, total: 0 }
  const runs = checkRuns.check_runs
  const runTotal = checkRuns.total_count ?? runs.length
  const statusTotal = combined.total_count ?? 0
  if (!Number.isInteger(runTotal) || runTotal < 0 || !Number.isInteger(statusTotal) || statusTotal < 0) {
    return { status: 'unavailable', passed: 0, total: 0 }
  }
  if (runTotal > runs.length) return { status: 'unavailable', passed: 0, total: runTotal + statusTotal }
  const passedRuns = runs.filter((run) => run.status === 'completed' && run.conclusion === 'success').length
  const hasPendingRuns = runs.some((run) => run.status !== 'completed')
  const statusPassed = statusTotal === 0 || combined.state === 'success'
  const statusPending = statusTotal > 0 && combined.state === 'pending'
  const passed = passedRuns + (combined.state === 'success' ? statusTotal : 0)
  const total = runTotal + statusTotal
  if (!total) return { status: 'none', passed: 0, total: 0 }
  if (hasPendingRuns || statusPending) return { status: 'pending', passed, total }
  if (passedRuns !== runTotal || !statusPassed) return { status: 'failed', passed, total }
  return { status: 'passed', passed, total }
}

async function finishGithubCallback(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  const state = request.nextUrl.searchParams.get('state')
  const cookieNonce = request.cookies.get(stateCookieName)?.value
  if (!state || !code || !cookieNonce) {
    return clearOAuthState(redirectToFrontend('error'))
  }

  let userId: number
  try {
    const verifiedState = await jwtVerify(state, signingKey(), {
      algorithms: ['HS256'],
      issuer: 'internhub',
      audience: 'github-oauth',
    })
    const nonce = verifiedState.payload.nonce
    userId = Number(verifiedState.payload.sub)
    if (typeof nonce !== 'string' || nonce !== cookieNonce || !Number.isSafeInteger(userId) || userId < 1) {
      throw new Error('OAuth state binding was invalid.')
    }
  } catch {
    return clearOAuthState(redirectToFrontend('error'))
  }

  try {
    const accessToken = await exchangeGithubCode(code)
    const profile = await githubApi('https://api.github.com/user', accessToken) as { id?: number; login?: string }
    if (!profile || !profile.id || !profile.login) throw new ApiError('GitHub returned an invalid profile.', 502)

    const pool = await getPool()
    const existing = await pool
      .request()
      .input('githubId', sql.VarChar(80), String(profile.id))
      .query<{ user_id: number }>('SELECT user_id FROM github_identities WHERE github_id = @githubId')
    if (existing.recordset[0] && existing.recordset[0].user_id !== userId) {
      return clearOAuthState(redirectToFrontend('already-linked'))
    }

    const current = await pool
      .request()
      .input('userId', sql.Int, userId)
      .query<{ user_id: number }>('SELECT user_id FROM github_identities WHERE user_id = @userId')
    if (current.recordset.length) {
      await pool
        .request()
        .input('userId', sql.Int, userId)
        .input('githubId', sql.VarChar(80), String(profile.id))
        .input('login', sql.VarChar(120), profile.login)
        .query(`
          UPDATE github_identities
          SET github_id = @githubId, login = @login, updated_at = GETUTCDATE()
          WHERE user_id = @userId
        `)
    } else {
      await pool
        .request()
        .input('userId', sql.Int, userId)
        .input('githubId', sql.VarChar(80), String(profile.id))
        .input('login', sql.VarChar(120), profile.login)
        .query(`
          INSERT INTO github_identities (user_id, github_id, login, created_at, updated_at)
          VALUES (@userId, @githubId, @login, GETUTCDATE(), GETUTCDATE())
        `)
    }
    return clearOAuthState(redirectToFrontend('connected'))
  } catch (error) {
    console.error('GitHub OAuth callback failed:', error)
    return clearOAuthState(redirectToFrontend('error'))
  }
}

function parseRepositoryUrl(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new ApiError('Enter a repository URL in the form https://github.com/owner/repository.', 422)
  }
  const parts = url.pathname.split('/')
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.search || url.hash
    || parts.length !== 3 || !parts[1] || !parts[2] || parts[2].endsWith('.git')) {
    throw new ApiError('Enter a repository URL in the form https://github.com/owner/repository.', 422)
  }
  return { owner: parts[1], repo: parts[2], canonical: `https://github.com/${parts[1]}/${parts[2]}` }
}

function wordPresent(keywords: string[], text: string) {
  return keywords.some((keyword) => {
    const escaped = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(text)
  })
}

function globMatch(name: string, pattern: string) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${escaped}$`, 'i').test(name)
}

function extensionOf(path: string) {
  const name = path.split('/').at(-1) ?? path
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

function extensionsForRule(rule?: EvidenceRule) {
  const extensions = new Set((rule?.extensions ?? [])
    .map((extension) => extension.toLowerCase())
    .filter((extension) => sourceExtensions.has(extension)))
  if (extensions.has('.jsx')) extensions.add('.js')
  if (extensions.has('.tsx')) extensions.add('.ts')
  return extensions
}

function isTestPath(path: string) {
  return /(^|\/)(tests?|specs?)(\/|$)|(^|[._-])(test|spec)[._-]/i.test(path)
}

function meaningfulLines(content: string) {
  return content.split(/\r?\n/)
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter(({ line }) => line.length > 0
      && !/^(?:\/\/|#|--|\/\*|\*|<!--|REM\b)/i.test(line))
}

function hasImplementationShape(content: string) {
  return meaningfulLines(content).some(({ line }) =>
    /\b(?:function|def|class|fn|func|if|for|while|switch|return|SELECT|CREATE|export|async)\b/i.test(line),
  )
}

function hasSubstantiveCode(content: string) {
  const lines = meaningfulLines(content)
  return lines.length >= 5 && hasImplementationShape(content)
}

function hasTestCode(path: string, content: string) {
  const code = meaningfulLines(content).map(({ line }) => line).join('\n')
  return isTestPath(path)
    && meaningfulLines(content).length >= 7
    && /\b(?:test|it|describe|assert|expect|pytest|unittest)\b/i.test(code)
}

function declaredSymbols(content: string) {
  const symbols = new Set<string>()
  for (const match of content.matchAll(/\b(?:def|class|function|fn|func)\s+([A-Za-z_$][\w$]*)/g)) {
    symbols.add(match[1])
  }
  for (const match of content.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) {
    symbols.add(match[1])
  }
  return [...symbols]
}

function testReferencesSource(sourcePath: string, sourceContent: string, testContent: string) {
  const sourceName = sourcePath.split('/').at(-1) ?? sourcePath
  const moduleName = sourceName.slice(0, sourceName.lastIndexOf('.')).toLowerCase()
  const importLines = meaningfulLines(testContent)
    .map(({ line }) => line)
    .filter((line) => /\b(?:from|import|require)\b/i.test(line))
  if (importLines.some((line) => line.toLowerCase().includes(moduleName))) return true
  const testLines = meaningfulLines(testContent)
    .map(({ line }) => line)
    .filter((line) => !/^(?:def\s+test_|(?:async\s+)?function\s+test\b|(?:test|it|describe)\s*\()/i.test(line))
  return declaredSymbols(sourceContent).some((symbol) =>
    testLines.some((line) => new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(line)),
  )
}

function sourceExcerpt(path: string, content: string) {
  const meaningful = meaningfulLines(content)
  const index = meaningful.findIndex(({ line }) =>
    /\b(?:function|def|class|fn|func|if|for|while|switch|return|SELECT|CREATE|export|async)\b/i.test(line),
  )
  if (index < 0) return null
  const { line, number } = meaningful[index]
  return `${path}:${number} ${line.slice(0, 140)}`
}

function dependencyImported(dependency: string, content: string) {
  const escaped = dependency.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const moduleSpecifier = new RegExp(`\\b(?:from|import|require)\\s*\\(?\\s*['"]${escaped}(?:/[^'"]*)?['"]`, 'i')
  const pythonImport = new RegExp(`\\b(?:from|import)\\s+${escaped}(?:\\b|\\.)`, 'i')
  return moduleSpecifier.test(content) || pythonImport.test(content)
}

function fileEvidence(paths: string[], rule: EvidenceRule) {
  const evidence: string[] = []
  const ruleNames = (rule.file_names ?? []).map((value) => value.toLowerCase())
  const extensions = (rule.extensions ?? []).map((value) => value.toLowerCase())
  let matches = 0
  for (const path of paths) {
    const normalized = path.toLowerCase()
    const name = normalized.split('/').at(-1) ?? normalized
    if (ruleNames.some((value) => normalized === value || globMatch(name, value) || normalized.startsWith(`${value.replace(/\/$/, '')}/`))) {
      matches += 1
      if (matches <= 5) evidence.push(`${path} is present; file presence alone is not proof of the skill`)
    } else {
      const extension = extensions.find((value) => normalized.endsWith(value))
      if (extension) {
        matches += 1
        if (matches <= 5) evidence.push(`${path} has a ${extension} extension; source contents are checked separately`)
      }
    }
  }
  if (matches > 5) evidence.push(`${matches - 5} additional matching files were not listed`)
  return evidence
}

function analyzeEvidence(
  paths: string[],
  contents: Record<string, string>,
  languages: Record<string, number>,
  checks: GithubChecks,
): SkillEvidence[] {
  const evidenceRules = evidenceRulesData as { skills: Record<string, EvidenceRule> }
  const languageNames = new Set(Object.keys(languages).map((language) => language.toLowerCase()))
  const sourceFiles = Object.entries(contents).filter(([path]) => sourceExtensions.has(extensionOf(path)))
  const testFiles = sourceFiles.filter(([path]) => isTestPath(path))
  return Object.entries(evidenceRules.skills).map(([skill, rule]) => {
    const evidence = fileEvidence(paths, rule)
    const languageSkill = (rule.languages ?? []).some((language) => language.toLowerCase() === skill.toLowerCase())
    const dependencies = rule.dependency_names ?? []
    const relevantExtensions = extensionsForRule(rule)
    const sourceMatches = sourceFiles.filter(([path, content]) => {
      if (isTestPath(path)) return false
      if (languageSkill) {
        return relevantExtensions.has(extensionOf(path))
      }
      return dependencies.some((dependency) => dependencyImported(dependency, content))
    })
    const substantiveSources = sourceMatches.filter(([, content]) => hasSubstantiveCode(content))
    const substantiveTests = testFiles.filter(([path, content]) =>
      hasTestCode(path, content)
        && substantiveSources.some(([sourcePath, sourceContent]) =>
          testReferencesSource(sourcePath, sourceContent, content),
        ),
    )
    let importedEvidenceCount = 0
    for (const [path, content] of sourceMatches) {
      for (const dependency of dependencies) {
        if (dependencyImported(dependency, content) && importedEvidenceCount < 5) {
          evidence.push(`${path} imports ${dependency}`)
          importedEvidenceCount += 1
        }
      }
    }
    if (substantiveSources.length) {
      for (const [path, content] of substantiveSources.slice(0, 3)) {
        const excerpt = sourceExcerpt(path, content)
        if (excerpt) evidence.push(`Implementation evidence: ${excerpt}`)
      }
    }
    if (substantiveTests.length) {
      const [path, content] = substantiveTests[0]
      const excerpt = sourceExcerpt(path, content)
      evidence.push(excerpt ? `Related test code (not run): ${excerpt}` : `Related test code found (not run) in ${path}`)
    }
    if (substantiveSources.length) {
      if (!substantiveTests.length) evidence.push('No related test code was found; tests are supporting evidence.')
      evidence.push(`GitHub checks for this snapshot: ${checks.status} (${checks.passed}/${checks.total} passing)`)
    }
    for (const [path, content] of Object.entries(contents)) {
      const name = path.toLowerCase().split('/').at(-1)
      if (['readme.md', 'readme', 'readme.txt'].includes(name ?? '') || sourceExtensions.has(extensionOf(path))) continue
      for (const dependency of dependencies) {
        if (wordPresent([dependency], content)) evidence.push(`${path} configures ${dependency.toLowerCase()}; configuration alone is not proof`)
      }
    }
    for (const language of rule.languages ?? []) {
      if (languageNames.has(language.toLowerCase())) evidence.push(`GitHub reports ${language}; language totals alone are not proof`)
    }
    const readme = Object.entries(contents)
      .filter(([path]) => (path.toLowerCase().split('/').at(-1) ?? '').startsWith('readme'))
      .map(([, content]) => content)
      .join(' ')
    for (const keyword of rule.readme_keywords ?? []) {
      if (wordPresent([keyword], readme)) evidence.push(`README mentions ${keyword}; documentation alone is not proof`)
    }
    const strength: EvidenceStrength = substantiveSources.length
      ? 'strong'
      : sourceMatches.some(([, content]) => hasImplementationShape(content))
        ? 'moderate'
        : evidence.length
          ? 'weak'
          : null
    return { skill, detected: evidence.length > 0, strength, evidence }
  })
}

function selectedContentPaths(paths: string[], targetSkill?: string) {
  const allRules = (evidenceRulesData as { skills: Record<string, EvidenceRule> }).skills
  const names = new Set([
    'package.json', 'requirements.txt', 'pyproject.toml', 'pom.xml', 'build.gradle',
    'dockerfile', 'docker-compose.yml', 'cargo.toml', 'go.mod', 'gemfile',
    'composer.json', 'pubspec.yaml', 'makefile',
  ])
  const targetRule = targetSkill ? allRules[targetSkill] : undefined
  const declaredNames = (targetRule ? [targetRule] : Object.values(allRules))
    .flatMap((rule) => rule.file_names ?? [])
    .map((name) => name.toLowerCase())
  const targetExtensions = extensionsForRule(targetRule)
  const candidates = paths.filter((filePath) => {
    const normalized = filePath.toLowerCase()
    const name = normalized.split('/').at(-1) ?? normalized
    if (/(^|\/)(node_modules|vendor|dist|build|coverage|\.next|\.venv|venv|target|out)\//i.test(filePath)) return false
    const extension = extensionOf(filePath)
    const sourceFile = sourceExtensions.has(extension) && (!targetSkill || !targetExtensions.size || targetExtensions.has(extension) || isTestPath(filePath))
    const declaredEvidenceFile = !targetSkill && declaredNames.some((pattern) =>
      normalized === pattern || globMatch(name, pattern) || normalized.startsWith(`${pattern.replace(/\/$/, '')}/`),
    )
    const supportingFile = !targetSkill && (names.has(name) || declaredEvidenceFile
      || normalized.startsWith('.github/workflows/')
      || name.startsWith('readme'))
    return sourceFile || supportingFile
  })
  return candidates.sort((left, right) => {
    const priority = (path: string) => isTestPath(path) ? 0 : sourceExtensions.has(extensionOf(path)) ? 1 : 2
    return priority(left) - priority(right) || left.localeCompare(right)
  })
}

async function analyzeRepository(repoUrl: string, identity: GithubIdentity, targetSkill?: string): Promise<RepoAnalysis> {
  const { owner, repo, canonical } = parseRepositoryUrl(repoUrl)
  if (identity.login.toLowerCase() !== owner.toLowerCase()) {
    throw new ApiError('Repository owner must match your linked GitHub login.', 403)
  }
  let apiToken = process.env.GITHUB_API_TOKEN
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  let repoData: { fork?: boolean; private?: boolean; default_branch?: string }
  let authWarning: string | undefined
  try {
    repoData = await githubApi(base, apiToken) as typeof repoData
  } catch (error) {
    if (!apiToken || !(error instanceof GitHubTokenRejectedError)) throw error
    repoData = await githubApi(base) as typeof repoData
    if (repoData.private !== false) throw error
    apiToken = undefined
    authWarning = 'GITHUB_API_TOKEN was rejected. This public repository is being checked without authentication; set a valid token to avoid API rate limits.'
    console.warn('GitHub API token was rejected; continuing public repository analysis without authentication.')
  }
  if (repoData.fork) throw new ApiError('Forked repositories cannot be verified.', 400)
  if (!repoData.default_branch) throw new ApiError('GitHub did not report the repository default branch.', 502)
  const head = await githubApi(`${base}/commits/${encodeURIComponent(repoData.default_branch)}`, apiToken) as { sha?: string }
  if (!head.sha || !/^[0-9a-f]{40}$/i.test(head.sha)) {
    throw new ApiError('GitHub did not return a valid commit for the default branch.', 502)
  }
  const commitSha = head.sha
  const [languages, tree, checks] = await Promise.all([
    githubApi(`${base}/languages`, apiToken) as Promise<Record<string, number>>,
    githubApi(`${base}/git/trees/${commitSha}?recursive=1`, apiToken) as Promise<{
      tree?: { path?: string; type?: string }[]
      truncated?: boolean
    }>,
    githubChecks(base, commitSha, apiToken),
  ])
  const treeEntries = tree.tree ?? []
  const paths = treeEntries.slice(0, maxTreeEntries)
    .flatMap((item) => item.path && (!item.type || item.type === 'blob') ? [item.path] : [])
  const warnings: string[] = []
  if (tree.truncated || treeEntries.length > maxTreeEntries) {
    warnings.push('GitHub returned an incomplete file list. This repository cannot be verified until the scan is complete.')
  }
  const candidates = selectedContentPaths(paths, targetSkill)
  if (candidates.length > maxAnalysisFiles) {
    warnings.push(`The repository has more than ${maxAnalysisFiles} relevant files. Only a partial scan was possible; verification is disabled.`)
  }
  const selectedPaths = candidates.slice(0, maxAnalysisFiles)
  const contents: Record<string, string> = {}
  let totalBytes = 0
  for (const filePath of selectedPaths) {
    const encodedPath = filePath.split('/').map(encodeURIComponent).join('/')
    let file: { encoding?: string; content?: string; size?: number }
    try {
      file = await githubApi(`${base}/contents/${encodedPath}?ref=${encodeURIComponent(commitSha)}`, apiToken) as typeof file
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error
      warnings.push(`${filePath} could not be read; the scan is incomplete.`)
      continue
    }
    if (file.encoding !== 'base64' || !file.content) {
      warnings.push(`${filePath} could not be read as text; the scan is incomplete.`)
      continue
    }
    const bytes = Buffer.from(file.content, 'base64')
    if ((file.size ?? bytes.byteLength) > maxFileBytes) {
      warnings.push(`${filePath} is larger than the per-file inspection limit; the scan is incomplete.`)
      continue
    }
    if (totalBytes + bytes.byteLength > maxAnalysisBytes) {
      warnings.push('The repository exceeded the total source inspection limit; the scan is incomplete.')
      break
    }
    totalBytes += bytes.byteLength
    contents[filePath] = bytes.toString('utf8')
  }
  const sourceFilesExamined = Object.keys(contents).filter((path) => sourceExtensions.has(extensionOf(path))).length
  if (!sourceFilesExamined) warnings.push('No supported source files were inspected.')
  const scan: RepositoryScan = {
    complete: warnings.length === 0,
    filesDiscovered: candidates.length,
    filesExamined: Object.keys(contents).length,
    sourceFilesExamined,
    warnings,
  }
  return {
    repo_url: canonical,
    commit_sha: commitSha,
    languages,
    skills: analyzeEvidence(paths, contents, languages, checks),
    scan,
    checks,
    ...(authWarning ? { auth_warning: authWarning } : {}),
  }
}

async function linkedGithubIdentity(userId: number): Promise<GithubIdentity | undefined> {
  const pool = await getPool()
  const result = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query<GithubIdentity>('SELECT github_id, login FROM github_identities WHERE user_id = @userId')
  return result.recordset[0]
}

async function githubStatus(request: NextRequest) {
  const user = await authenticate(request)
  studentId(user)
  const identity = await linkedGithubIdentity(user.id)
  return NextResponse.json({ connected: !!identity, login: identity?.login ?? null })
}

async function githubDisconnect(request: NextRequest) {
  const user = await authenticate(request)
  studentId(user)
  const pool = await getPool()
  await pool.request().input('userId', sql.Int, user.id).query('DELETE FROM github_identities WHERE user_id = @userId')
  return NextResponse.json({ connected: false })
}

async function githubAnalyze(request: NextRequest) {
  const user = await authenticate(request)
  rateLimit(user.id, 'github-analyze', 5)
  const student = studentId(user)
  const input = analyzeSchema.parse(await readJson(request))
  const identity = await linkedGithubIdentity(user.id)
  if (!identity) throw new ApiError('Sign in with GitHub first.', 400)
  const analysis = await analyzeRepository(input.repo_url, identity)
  const eligible = analysis.skills
    .filter((item) => item.detected && item.strength === 'strong')
    .map((item) => item.skill)
  const repoDetail = `${analysis.repo_url}${githubVerificationVersion}${analysis.commit_sha}`
  const pool = await getPool()
  const stored = await pool
    .request()
    .input('studentId', sql.Int, student)
    .input('repoDetail', sql.VarChar(500), repoDetail)
    .query<{ skill: string | null }>(`
      SELECT skill FROM verifications
      WHERE student_id = @studentId AND method = 'github' AND detail = @repoDetail
    `)
  const verifiedSkills = new Set(stored.recordset.flatMap((row) => row.skill ? [row.skill] : []))
  const verified = analysis.skills
    .filter((item) => analysis.scan.complete && item.strength === 'strong' && verifiedSkills.has(item.skill))
    .map((item) => item.skill)
  return NextResponse.json({ ...analysis, eligible, verified })
}

async function githubVerify(request: NextRequest) {
  const user = await authenticate(request)
  rateLimit(user.id, 'github-verify', 5)
  const student = studentId(user)
  const input = verifySchema.parse(await readJson(request))
  const skill = checkSkill(input.skill, await getRoadmapSkills())
  if (!isTechnicalSkill(skill)) throw new ApiError('GitHub verification is unavailable for this skill.', 400)
  const identity = await linkedGithubIdentity(user.id)
  if (!identity) throw new ApiError('Sign in with GitHub first.', 400)
  const analysis = await analyzeRepository(input.repo_url, identity, skill)
  const skillResult = analysis.skills.find((item) => item.skill === skill)
  if (!skillResult) throw new ApiError('Skill evidence is unavailable.', 500)
  const passed = analysis.scan.complete && skillResult.strength === 'strong'

  if (passed) {
    const pool = await getPool()
    const repoDetail = `${analysis.repo_url}${githubVerificationVersion}${analysis.commit_sha}`
    const repoDetailPrefix = `${analysis.repo_url}${githubVerificationVersion}`
    const reused = await pool
      .request()
      .input('skill', sql.VarChar(120), skill)
      .input('repoUrl', sql.VarChar(500), analysis.repo_url)
      .input('legacyRepoDetail', sql.VarChar(500), `${analysis.repo_url}#source-tests-v2`)
      .input('repoDetailPrefix', sql.VarChar(500), repoDetailPrefix)
      .input('studentId', sql.Int, student)
      .query<{ id: number }>(`
        SELECT TOP (1) id FROM verifications
        WHERE skill = @skill
          AND (
            detail = @repoUrl
            OR detail = @legacyRepoDetail
            OR LEFT(detail, LEN(@repoDetailPrefix)) = @repoDetailPrefix
          )
          AND student_id <> @studentId
      `)
    if (reused.recordset.length) {
      throw new ApiError('This repository was already used for this skill by another account.', 409)
    }

    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const existing = await transaction
        .request()
        .input('studentId', sql.Int, student)
        .input('skill', sql.VarChar(120), skill)
        .query<{ id: number }>('SELECT TOP (1) id FROM verifications WHERE student_id = @studentId AND skill = @skill')
      if (existing.recordset.length) {
        await transaction
          .request()
          .input('studentId', sql.Int, student)
          .input('skill', sql.VarChar(120), skill)
          .input('repoDetail', sql.VarChar(500), repoDetail)
          .query(`
            UPDATE verifications
            SET method = 'github', detail = @repoDetail, verified_at = GETUTCDATE(), decision = 'verified'
            WHERE student_id = @studentId AND skill = @skill
          `)
      } else {
        await transaction
          .request()
          .input('studentId', sql.Int, student)
          .input('skill', sql.VarChar(120), skill)
          .input('repoDetail', sql.VarChar(500), repoDetail)
          .query(`
            INSERT INTO verifications (student_id, skill, method, detail, verified_at, decision, created_at)
            VALUES (@studentId, @skill, 'github', @repoDetail, GETUTCDATE(), 'verified', GETUTCDATE())
          `)
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
  }

  return NextResponse.json({
    passed,
    skill,
    detected: skillResult.detected,
    strength: skillResult.strength,
    evidence: skillResult.evidence,
    scan: analysis.scan,
  })
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await context.params
    if (path.join('/') === 'login') return await startGithubLogin(request)
    if (path.join('/') === 'callback') return await finishGithubCallback(request)
    if (path.join('/') === 'status') return await githubStatus(request)
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js GitHub request failed')
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await context.params
    if (path.join('/') === 'analyze') return await githubAnalyze(request)
    if (path.join('/') === 'verify') return await githubVerify(request)
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid GitHub request.' }, { status: 422 })
    return apiErrorResponse(error, 'Next.js GitHub request failed')
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await context.params
    if (path.join('/') === 'disconnect') return await githubDisconnect(request)
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js GitHub disconnect failed')
  }
}
