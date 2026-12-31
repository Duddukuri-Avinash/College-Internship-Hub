export type GithubRepositoryFile = { path: string; content: string }

export type GithubRepositoryReport = {
  overall_score: number
  summary: string
  languages: string[]
  dependencies: string[]
  scores: {
    readability: GithubAnalysisDimension
    structure: GithubAnalysisDimension
    security: GithubAnalysisDimension
    testing: GithubAnalysisDimension
  }
  strengths: GithubAnalysisItem[]
  issues: GithubAnalysisIssue[]
  suggestions: GithubAnalysisItem[]
  scope: {
    source_files: number
    test_files: number
    configuration_files: number
  }
}

type GithubAnalysisDimension = {
  score: number
  label: 'Good' | 'Needs attention' | 'Limited evidence'
  summary: string
}
type GithubAnalysisItem = { summary: string; evidence: string[] }
type GithubAnalysisIssue = GithubAnalysisItem & {
  severity: 'high' | 'medium' | 'low'
  title: string
}

const sourceExtensions = new Set([
  '.c', '.cc', '.cpp', '.cs', '.cxx', '.dart', '.ex', '.exs', '.fs', '.fsx',
  '.go', '.graphql', '.h', '.hpp', '.hs', '.html', '.java', '.js', '.jsx',
  '.kt', '.kts', '.lua', '.m', '.mjs', '.mm', '.php', '.pl', '.py', '.r',
  '.rb', '.rs', '.scala', '.scss', '.sh', '.sql', '.swift', '.tf', '.ts',
  '.tsx', '.vue',
])
const configurationNames = new Set([
  'package.json', 'requirements.txt', 'pyproject.toml', 'pom.xml', 'build.gradle',
  'dockerfile', 'docker-compose.yml', 'cargo.toml', 'go.mod', 'gemfile',
  'composer.json', 'pubspec.yaml', 'makefile',
])

function extensionOf(path: string) {
  const name = path.split('/').at(-1) ?? path
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

function isTestPath(path: string) {
  return /(^|\/)(tests?|specs?)(\/|$)|(^|[._-])(test|spec)[._-]/i.test(path)
}

function sourceLines(content: string) {
  return content.split(/\r?\n/)
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter(({ line }) => line.length > 0)
}

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function dimension(score: number, good: string, limited: string): GithubAnalysisDimension {
  return {
    score: clamp(score),
    label: score >= 75 ? 'Good' : score >= 45 ? 'Needs attention' : 'Limited evidence',
    summary: score >= 45 ? good : limited,
  }
}

function extractDependencies(files: GithubRepositoryFile[]) {
  const dependencies = new Set<string>()
  for (const file of files) {
    const name = file.path.toLowerCase().split('/').at(-1) ?? ''
    if (name === 'package.json') {
      try {
        const parsed = JSON.parse(file.content) as {
          dependencies?: Record<string, unknown>
          devDependencies?: Record<string, unknown>
          peerDependencies?: Record<string, unknown>
        }
        for (const group of [parsed.dependencies, parsed.devDependencies, parsed.peerDependencies]) {
          if (group) Object.keys(group).forEach((dependency) => dependencies.add(dependency))
        }
      } catch {
        dependencies.add('package.json (invalid JSON)')
      }
    } else if (name === 'requirements.txt') {
      for (const line of file.content.split(/\r?\n/)) {
        const dependency = line.trim().split(/[<>=!~;\[\]]/)[0]?.trim()
        if (dependency && !dependency.startsWith('#')) dependencies.add(dependency)
      }
    } else if (name === 'pyproject.toml') {
      for (const match of file.content.matchAll(/(?:^|\n)\s*["']?([A-Za-z0-9_.-]+)["']?\s*[=<>~]/g)) {
        dependencies.add(match[1])
      }
    } else if (name === 'pom.xml') {
      for (const match of file.content.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) {
        dependencies.add(match[1])
      }
    } else if (name === 'build.gradle' || name === 'build.gradle.kts') {
      for (const match of file.content.matchAll(/(?:implementation|api|testImplementation)\s*\(?["']([^"']+)["']/g)) {
        dependencies.add(match[1])
      }
    }
  }
  for (const file of files) {
    const extension = extensionOf(file.path)
    if (extension === '.py') {
      for (const match of file.content.matchAll(
        /^\s*(?:from\s+([A-Za-z_][\w.]*)\s+import\b|import\s+([A-Za-z_][\w.]*))/gm,
      )) {
        dependencies.add((match[1] ?? match[2]).split('.')[0])
      }
    } else if (['.js', '.jsx', '.mjs', '.ts', '.tsx', '.vue'].includes(extension)) {
      const imports = file.content.matchAll(
        /^\s*(?:import\s+(?:.+?\s+from\s+)?|export\s+.+?\s+from\s+)["']([^"']+)["']/gm,
      )
      for (const match of imports) {
        if (!match[1].startsWith('.')) dependencies.add(match[1].split('/')[0])
      }
      for (const match of file.content.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)) {
        if (!match[1].startsWith('.')) dependencies.add(match[1].split('/')[0])
      }
    }
  }
  return [...dependencies].sort((left, right) => left.localeCompare(right))
}

function pythonSyntaxIssues(content: string) {
  const issues: string[] = []
  const lines = content.split(/\r?\n/)
  let previousIndent = 0
  let previousWasBlock = false
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    const indent = raw.match(/^[ \t]*/)?.[0].length ?? 0
    if (previousWasBlock && indent <= previousIndent) {
      issues.push(`Python line ${index + 1}: a block following a colon is not indented.`)
    }
    if (raw.includes('\t') && raw.includes(' ')) {
      issues.push(`Python line ${index + 1}: tabs and spaces are mixed.`)
    }
    previousIndent = indent
    previousWasBlock = raw.trim().endsWith(':')
  }
  return issues
}

function securityIssues(files: GithubRepositoryFile[]) {
  const issues: GithubAnalysisIssue[] = []
  const rules = [
    {
      severity: 'high' as const,
      title: 'Code runs text as instructions',
      pattern: /\b(?:eval|exec)\s*\(/,
      summary: 'The code runs instructions built from text. If that text comes from an untrusted source, it could make the program do something unintended.',
    },
    {
      severity: 'high' as const,
      title: 'Possible unsafe database query',
      pattern: /(?:execute|executemany)\s*\(\s*(?:f["']|["'][^"']*\s*\+|["'][^"']*\s*%|query)\s*/,
      summary: 'A database query seems to be assembled from pieces of text. If it includes user input, that input could change what the query does.',
    },
    {
      severity: 'medium' as const,
      title: 'Possible unsafe webpage content',
      pattern: /\b(?:innerHTML|outerHTML|document\.write)\s*[=(]/,
      summary: 'The code puts HTML directly on a webpage. If it includes user input, it could display or run something unintended.',
    },
    {
      severity: 'medium' as const,
      title: 'Possible unsafe system command',
      pattern: /\b(?:shell\s*=\s*True|subprocess\.(?:call|run|Popen)\s*\([^)]*shell\s*=\s*True)/,
      summary: 'The code asks the system to run a command. If unchecked user input reaches that command, it could trigger unintended actions.',
    },
    {
      severity: 'medium' as const,
      title: 'Possible password or key in code',
      pattern: /\b(?:api[_-]?key|secret|password|token)\s*[=:]\s*[\"'][^\"']{8,}[\"']/i,
      summary: 'A value that looks like a password, access key, or token is written directly in the code.',
    },
    {
      severity: 'low' as const,
      title: 'Outdated hash method',
      pattern: /\b(?:md5|sha1)\s*\(/i,
      summary: 'The code uses MD5 or SHA-1, older hash methods that are not suitable for security-sensitive data.',
    },
  ]
  for (const file of files) {
    for (const rule of rules) {
      for (const line of sourceLines(file.content)) {
        if (rule.pattern.test(line.line)) {
          issues.push({
            severity: rule.severity,
            title: rule.title,
            summary: rule.summary,
            evidence: [`${file.path}:${line.number} ${line.line.slice(0, 180)}`],
          })
        }
      }
    }
  }
  return issues.slice(0, 12)
}

export function analyzeGithubRepository(
  files: GithubRepositoryFile[],
  languages: Record<string, number>,
): GithubRepositoryReport {
  const sourceFiles = files.filter((file) => sourceExtensions.has(extensionOf(file.path)) && !isTestPath(file.path))
  const testFiles = files.filter((file) => isTestPath(file.path))
  const configurationFiles = files.filter((file) =>
    configurationNames.has(file.path.toLowerCase().split('/').at(-1) ?? ''),
  )
  const sourceText = sourceFiles.map((file) => file.content).join('\n')
  const sourceLinesCount = sourceFiles.flatMap((file) => sourceLines(file.content)).length
  const longLines = sourceFiles.flatMap((file) =>
    sourceLines(file.content).filter(({ line }) => line.length > 120),
  )
  const commentLines = sourceFiles.flatMap((file) =>
    sourceLines(file.content).filter(({ line }) => /^(?:#|\/\/|\/\*|\*)/.test(line)),
  )
  const syntaxIssues = sourceFiles.flatMap((file) =>
    extensionOf(file.path) === '.py' ? pythonSyntaxIssues(file.content).map((issue) => `${file.path}: ${issue}`) : [],
  )

  let readabilityScore = sourceLinesCount ? 100 : 0
  readabilityScore -= Math.min(35, (longLines.length / Math.max(1, sourceLinesCount)) * 100)
  readabilityScore -= Math.min(20, (syntaxIssues.length / Math.max(1, sourceLinesCount)) * 100)
  if (sourceLinesCount > 300 && commentLines.length / sourceLinesCount < 0.05) readabilityScore -= 10
  readabilityScore = clamp(readabilityScore)

  let structureScore = sourceFiles.length ? 70 : 0
  if (sourceFiles.length > 1) structureScore += 10
  if (new Set(sourceFiles.map((file) => file.path.split('/').slice(0, -1).join('/'))).size > 1) structureScore += 10
  if (configurationFiles.length) structureScore += 10
  if (sourceFiles.length === 1 && sourceLinesCount > 300) structureScore -= 20
  structureScore = clamp(structureScore)

  const security = securityIssues(sourceFiles)
  let securityScore = sourceFiles.length ? 100 : 0
  for (const issue of security) {
    securityScore -= issue.severity === 'high' ? 25 : issue.severity === 'medium' ? 15 : 8
  }
  securityScore = clamp(securityScore)

  const testText = testFiles.map((file) => file.content).join('\n')
  const testAssertions = (testText.match(/\b(?:assert|expect\s*\(|assert[A-Z]\w*)\b/g) ?? []).length
  const testFunctions = (testText.match(/\b(?:test_|describe\s*\(|it\s*\(|def\s+test_)/g) ?? []).length
  let testingScore = testFiles.length ? 45 : 0
  if (testFunctions) testingScore += 25
  if (testAssertions) testingScore += 30
  testingScore = clamp(testingScore)

  const scores = {
    readability: dimension(readabilityScore,
      'The sampled source is reasonably readable.',
      'The source has limited readability evidence or syntax concerns.',
    ),
    structure: dimension(structureScore,
      'The repository has a usable source and configuration structure.',
      'The repository structure is too small or too monolithic to assess confidently.',
    ),
    security: dimension(securityScore,
      'No common risky patterns were found in the sampled source.',
      'Common risk patterns were found or the source evidence was limited.',
    ),
    testing: dimension(testingScore,
      'Test files and assertions were found.',
      'No meaningful test evidence was found.',
    ),
  }
  const overallScore = clamp(
    (scores.readability.score + scores.structure.score + scores.security.score + scores.testing.score) / 4,
  )
  const dependencies = extractDependencies(files)
  const languageNames = Object.keys(languages).sort((left, right) => left.localeCompare(right))
  const strengths: GithubAnalysisItem[] = []
  if (testFunctions && testAssertions) strengths.push({
    summary: 'Automated tests check the code and verify expected results.',
    evidence: testFiles.slice(0, 3).map((file) => file.path),
  })
  if (configurationFiles.length) strengths.push({
    summary: 'The project includes a file that lists its packages or build setup.',
    evidence: configurationFiles.slice(0, 3).map((file) => file.path),
  })

  const issues: GithubAnalysisIssue[] = [...security]
  if (syntaxIssues.length) {
    issues.push({
      severity: 'high',
      title: 'Possible Python formatting error',
      summary: 'Python code may be indented incorrectly, or tabs and spaces may be mixed.',
      evidence: syntaxIssues.slice(0, 5),
    })
  }
  if (!testFiles.length) {
    issues.push({
      severity: 'medium',
      title: 'No automated tests found',
      summary: 'No test files were found in the parts of the repository that were reviewed.',
      evidence: [],
    })
  }
  if (longLines.length) {
    issues.push({
      severity: 'low',
      title: 'Long lines of code',
      summary: `${longLines.length} lines are longer than 120 characters, which can make the code harder to read.`,
      evidence: longLines.slice(0, 5).map(({ line, number }) => `${line.slice(0, 120)} (line ${number})`),
    })
  }

  const suggestions: GithubAnalysisItem[] = []
  if (!testFiles.length) suggestions.push({
    summary: 'Add tests for the main calculations or data-processing steps so you can check that they work as expected.',
    evidence: sourceFiles.slice(0, 2).map((file) => file.path),
  })
  if (syntaxIssues.length) suggestions.push({
    summary: 'Fix the Python indentation or mixed tabs and spaces reported above before relying on the code.',
    evidence: syntaxIssues.slice(0, 3),
  })
  if (security.length) suggestions.push({
    summary: 'Review the flagged security risks and replace unsafe code or exposed secrets with safer alternatives.',
    evidence: security.slice(0, 3).flatMap((issue) => issue.evidence),
  })
  if (longLines.length) suggestions.push({
    summary: 'Wrap or split these long lines to make them easier to read and review without changing what the code does.',
    evidence: longLines.slice(0, 3).map(({ line }) => line.slice(0, 120)),
  })

  return {
    overall_score: overallScore,
    summary: overallScore >= 75
      ? 'The reviewed repository has a generally healthy static analysis profile.'
      : overallScore >= 45
        ? 'The reviewed repository has useful code but several areas need attention.'
        : 'The reviewed repository has limited evidence or significant static-analysis concerns.',
    languages: languageNames,
    dependencies,
    scores,
    strengths,
    issues,
    suggestions,
    scope: {
      source_files: sourceFiles.length,
      test_files: testFiles.length,
      configuration_files: configurationFiles.length,
    },
  }
}
