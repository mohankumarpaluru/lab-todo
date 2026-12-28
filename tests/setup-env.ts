// Deterministic environment for Vitest. GitHub env vars make the app select the
// GitHub transport, whose HTTP layer each test replaces with FakeGitHubServer.
process.env.GITHUB_PAT = 'test-github-pat-value'
process.env.GITHUB_OWNER = 'mohankumarpaluru'
process.env.GITHUB_DATA_REPO = 'lab-todo-data'
process.env.APP_ORIGIN = 'https://lab.runs-on.dev'
process.env.SESSION_SECRET = 'test-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz'
process.env.BOOTSTRAP_ADMIN_USERNAME = 'bootstrap'
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'bootstrap-temp-pass'
