import { randomUUID } from 'node:crypto'
import { Buffer } from 'node:buffer'

import { NextResponse, type NextRequest } from 'next/server'
import { SignJWT, jwtVerify } from 'jose'
import { z } from 'zod'

import { authenticate, signingKey, type CurrentUser } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import {
  analyzeGithubRepository,
  type GithubRepositoryReport,
} from '@/lib/server/github-repository-analysis'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { rateLimit, studentId } from '@/lib/server/skill-verification'

const stateCookieName = 'internhub_github_oauth_state'
const maxTreeEntries = 5000
const maxFileBytes = 100 * 1024
const maxAnalysisFiles = 100
const maxAnalysisBytes = 4 * 1024 * 1024
const sourceExtensions = new Set([
  '.c', '.cc', '.cpp', '.cs', '.cxx', '.dart', '.ex', '.exs', '.fs', '.fsx',
  '.go', '.gradle', '.graphql', '.h', '.hpp', '.hs', '.html', '.ini', '.java',
  '.js', '.jsx', '.json', '.kt', '.kts', '.lua', '.m', '.mjs', '.mm', '.php',
  '.pl', '.py', '.r', '.rb', '.rs', '.scala', '.scss', '.sh', '.sql', '.swift',
  '.tf', '.toml', '.ts', '.tsx', '.vue', '.xml', '.yaml', '.yml',
])
const analyzeSchema = z.object({
  repo_url: z.string().min(1).max(300),
})
type GithubIdentity = { github_id: string; login: string }
type GithubChecks = { status: 'passed' | 'failed' | 'pending' | 'none' | 'unavailable'; passed: number; total: number }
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
  scan: RepositoryScan
  checks: GithubChecks
  report: GithubRepositoryReport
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

function extensionOf(path: string) {
  const name = path.split('/').at(-1) ?? path
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

function isTestPath(path: string) {
  return /(^|\/)(tests?|specs?)(\/|$)|(^|[._-])(test|spec)[._-]/i.test(path)
}

function selectedContentPaths(paths: string[]) {
  const names = new Set([
    'package.json', 'requirements.txt', 'pyproject.toml', 'pom.xml', 'build.gradle',
    'dockerfile', 'docker-compose.yml', 'cargo.toml', 'go.mod', 'gemfile',
    'composer.json', 'pubspec.yaml', 'makefile',
  ])
  const candidates = paths.filter((filePath) => {
    const normalized = filePath.toLowerCase()
    const name = normalized.split('/').at(-1) ?? normalized
    if (name.startsWith('readme')) return false
    if (/(^|\/)(node_modules|vendor|dist|build|coverage|\.next|\.venv|venv|target|out)\//i.test(filePath)) return false
    const extension = extensionOf(filePath)
    const sourceFile = sourceExtensions.has(extension)
    const supportingFile = names.has(name) || normalized.startsWith('.github/workflows/')
    return sourceFile || supportingFile
  })
  return candidates.sort((left, right) => {
    const priority = (path: string) => isTestPath(path) ? 0 : sourceExtensions.has(extensionOf(path)) ? 1 : 2
    return priority(left) - priority(right) || left.localeCompare(right)
  })
}

async function analyzeRepository(
  repoUrl: string,
  identity: GithubIdentity,
): Promise<RepoAnalysis> {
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
    warnings.push('GitHub returned an incomplete file list. The repository scan is partial.')
  }
  const candidates = selectedContentPaths(paths)
  if (candidates.length > maxAnalysisFiles) {
    warnings.push(`The repository has more than ${maxAnalysisFiles} relevant files. Only a partial scan was possible.`)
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
  const report = analyzeGithubRepository(
    Object.entries(contents).map(([path, content]) => ({ path, content })),
    languages,
  )
  return {
    repo_url: canonical,
    commit_sha: commitSha,
    scan,
    checks,
    report,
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
  studentId(user)
  const input = analyzeSchema.parse(await readJson(request))
  const identity = await linkedGithubIdentity(user.id)
  if (!identity) throw new ApiError('Sign in with GitHub first.', 400)
  const analysis = await analyzeRepository(input.repo_url, identity)
  return NextResponse.json(analysis)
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
