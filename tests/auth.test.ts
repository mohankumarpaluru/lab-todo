import { describe, expect, it } from 'vitest'
import { POST as changePasswordRoute } from '@/app/api/auth/change-password/route'
import { POST as logoutRoute } from '@/app/api/auth/logout/route'
import { GET as sessionRoute } from '@/app/api/auth/session/route'
import { GET as boardsRoute } from '@/app/api/boards/route'
import { PATCH as userPatchRoute } from '@/app/api/users/[id]/route'
import { createSessionToken, SESSION_TTL_MS } from '@/src/lib/session'
import {
  RequestCapture,
  TEST_PAT,
  TEST_SESSION_SECRET,
  apiRequest,
  cookieFrom,
  fileContent,
  loginWithPassword,
  resetServerState,
  routeContext,
  seedUsers,
  setCookieHeader,
} from './helpers/api'

const BOOTSTRAP_PASSWORD = 'bootstrap-temp-pass'

async function sessionStatus(cookie: string): Promise<number> {
  const response = await sessionRoute(apiRequest('/auth/session', { cookie }))
  await response.text()
  return response.status
}

describe('authentication and session security', () => {
  it('seeds the bootstrap admin once and forces a password change before other APIs work', async () => {
    const github = resetServerState()

    const login = await loginWithPassword('bootstrap', BOOTSTRAP_PASSWORD)
    expect(login.response.status).toBe(200)
    expect(login.user?.mustChangePassword).toBe(true)
    expect(login.user?.role).toBe('admin')

    // Cookie attributes: HttpOnly; Secure; SameSite=Lax; Path=/todo; 7-day expiry.
    const rawCookie = setCookieHeader(login.response)
    expect(rawCookie).toMatch(/HttpOnly/i)
    expect(rawCookie).toMatch(/Secure/i)
    expect(rawCookie).toMatch(/SameSite=Lax/i)
    expect(rawCookie).toMatch(/Path=\/todo/)
    expect(rawCookie).toMatch(/Max-Age=604800/)
    expect(rawCookie).toContain('todo_session=')

    // Stored as a scrypt hash, never as plaintext; the response has no hash material.
    const usersFileText = fileContent(github, 'users.json')
    const usersFile = JSON.parse(usersFileText) as { users: Array<Record<string, unknown>> }
    expect(usersFile.users).toHaveLength(1)
    expect(usersFile.users[0].passwordHash).toBeTypeOf('string')
    expect(usersFile.users[0].mustChangePassword).toBe(true)
    expect(usersFile.users[0].sessionVersion).toBe(1)
    expect(usersFileText).not.toContain(BOOTSTRAP_PASSWORD)
    for (const secretField of ['passwordHash', 'passwordSalt', 'passwordParams', 'sessionVersion']) {
      expect(login.text).not.toContain(secretField)
    }
    expect(login.text).not.toContain(TEST_SESSION_SECRET)
    expect(login.text).not.toContain(TEST_PAT)

    // mustChangePassword blocks every protected API but allows session + change-password.
    const blockedBoards = await boardsRoute(apiRequest('/boards', { cookie: login.cookie }))
    const blockedCapture = await RequestCapture.from(blockedBoards)
    expect(blockedCapture.status).toBe(403)
    expect(blockedCapture.json.code).toBe('must_change_password')
    expect(await sessionStatus(login.cookie)).toBe(200)

    const wrongCurrent = await changePasswordRoute(
      apiRequest('/auth/change-password', {
        method: 'POST',
        cookie: login.cookie,
        body: { currentPassword: 'not-the-password', newPassword: 'brand-new-admin-password' },
      }),
    )
    expect(wrongCurrent.status).toBe(400)
    expect((await wrongCurrent.json()).error).toBe('Current password is incorrect.')

    const tooShort = await changePasswordRoute(
      apiRequest('/auth/change-password', {
        method: 'POST',
        cookie: login.cookie,
        body: { currentPassword: BOOTSTRAP_PASSWORD, newPassword: 'short' },
      }),
    )
    expect(tooShort.status).toBe(422)

    const unchanged = await changePasswordRoute(
      apiRequest('/auth/change-password', {
        method: 'POST',
        cookie: login.cookie,
        body: { currentPassword: BOOTSTRAP_PASSWORD, newPassword: BOOTSTRAP_PASSWORD },
      }),
    )
    expect(unchanged.status).toBe(422)

    const changed = await changePasswordRoute(
      apiRequest('/auth/change-password', {
        method: 'POST',
        cookie: login.cookie,
        body: { currentPassword: BOOTSTRAP_PASSWORD, newPassword: 'brand-new-admin-password' },
      }),
    )
    expect(changed.status).toBe(200)
    const changedBody = (await changed.json()) as { user: { mustChangePassword: boolean } }
    expect(changedBody.user.mustChangePassword).toBe(false)
    const renewedCookie = cookieFrom(changed)
    expect(renewedCookie).not.toBe(login.cookie)

    // Password change bumps sessionVersion: the old cookie is dead, the new one works.
    expect(await sessionStatus(login.cookie)).toBe(401)
    expect(await sessionStatus(renewedCookie)).toBe(200)
    const boardsAfter = await boardsRoute(apiRequest('/boards', { cookie: renewedCookie }))
    expect(boardsAfter.status).toBe(200)

    const storedAfter = JSON.parse(fileContent(github, 'users.json')) as {
      users: Array<{ mustChangePassword: boolean; sessionVersion: number }>
    }
    expect(storedAfter.users[0].mustChangePassword).toBe(false)
    expect(storedAfter.users[0].sessionVersion).toBe(2)

    // Temporary password stops working; the new one signs in.
    expect((await loginWithPassword('bootstrap', BOOTSTRAP_PASSWORD)).response.status).toBe(401)
    expect((await loginWithPassword('bootstrap', 'brand-new-admin-password')).response.status).toBe(200)
  })

  it('returns identical 401 responses for unknown usernames and wrong passwords and throttles failures', async () => {
    const github = resetServerState()
    await seedUsers(github, [{ id: 'user-linus', username: 'linus', password: 'linus-password-1' }])

    const ok = await loginWithPassword('linus', 'linus-password-1')
    expect(ok.response.status).toBe(200)
    expect(ok.cookie).toContain('todo_session=')

    const wrong = await loginWithPassword('linus', 'wrong-password-1')
    const startedAt = performance.now()
    const unknown = await loginWithPassword('nobody-here', 'whatever-password')
    const unknownDurationMs = performance.now() - startedAt

    expect(wrong.response.status).toBe(401)
    expect(unknown.response.status).toBe(401)
    expect(wrong.text).toBe(unknown.text)
    expect(wrong.text).toContain('Invalid username or password')
    // Unknown usernames still pay for scrypt, so timing does not reveal account existence.
    expect(unknownDurationMs).toBeGreaterThan(20)

    // The first wrong password above already counted as 1 failure; four more hit the limit (5).
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const failure = await loginWithPassword('linus', `bad-password-${attempt}`)
      expect(failure.response.status).toBe(401)
    }
    const throttled = await loginWithPassword('linus', 'linus-password-1')
    expect(throttled.response.status).toBe(429)
    expect(Number(throttled.response.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(throttled.text).toContain('Too many sign-in attempts')

    const logout = await logoutRoute(apiRequest('/auth/logout', { method: 'POST', cookie: ok.cookie, body: {} }))
    expect(logout.status).toBe(200)
    const cleared = setCookieHeader(logout)
    expect(cleared).toContain('Max-Age=0')
    expect(cleared).toMatch(/HttpOnly/i)
  })

  it('revokes sessions immediately on disable and reset and bumps sessionVersion on every credential change', async () => {
    const github = resetServerState()
    await seedUsers(github, [
      { id: 'user-ada', username: 'ada', password: 'ada-password-123', role: 'admin' },
      { id: 'user-mia', username: 'mia', password: 'mia-password-123' },
    ])
    const admin = await loginWithPassword('ada', 'ada-password-123')
    const member = await loginWithPassword('mia', 'mia-password-123')
    expect(admin.response.status).toBe(200)
    expect(member.response.status).toBe(200)
    expect(await sessionStatus(member.cookie)).toBe(200)

    const selfDisable = await userPatchRoute(
      apiRequest('/users/user-ada', { method: 'PATCH', cookie: admin.cookie, body: { status: 'disabled' } }),
      routeContext('user-ada'),
    )
    expect(selfDisable.status).toBe(400)
    expect((await selfDisable.json()).error).toContain('own account')

    const disabled = await userPatchRoute(
      apiRequest('/users/user-mia', { method: 'PATCH', cookie: admin.cookie, body: { status: 'disabled' } }),
      routeContext('user-mia'),
    )
    expect(disabled.status).toBe(200)
    const disabledBody = (await disabled.json()) as { user: Record<string, unknown> }
    expect(disabledBody.user.status).toBe('disabled')
    expect(disabledBody.user).not.toHaveProperty('passwordHash')

    // Existing token is rejected on the very next request; login is generic 401.
    expect(await sessionStatus(member.cookie)).toBe(401)
    const revokedBoards = await boardsRoute(apiRequest('/boards', { cookie: member.cookie }))
    expect(revokedBoards.status).toBe(401)
    const disabledLogin = await loginWithPassword('mia', 'mia-password-123')
    expect(disabledLogin.response.status).toBe(401)
    expect(disabledLogin.text).toContain('Invalid username or password')

    const enabled = await userPatchRoute(
      apiRequest('/users/user-mia', { method: 'PATCH', cookie: admin.cookie, body: { status: 'active' } }),
      routeContext('user-mia'),
    )
    expect(enabled.status).toBe(200)
    // Re-enabling does not resurrect the revoked token's sessionVersion.
    expect(await sessionStatus(member.cookie)).toBe(401)
    const freshMember = await loginWithPassword('mia', 'mia-password-123')
    expect(freshMember.response.status).toBe(200)
    expect(await sessionStatus(freshMember.cookie)).toBe(200)

    const reset = await userPatchRoute(
      apiRequest('/users/user-mia', { method: 'PATCH', cookie: admin.cookie, body: { temporaryPassword: 'temporary-reset-1' } }),
      routeContext('user-mia'),
    )
    expect(reset.status).toBe(200)
    expect((await reset.json()).user.mustChangePassword).toBe(true)
    expect(await sessionStatus(freshMember.cookie)).toBe(401)
    expect((await loginWithPassword('mia', 'mia-password-123')).response.status).toBe(401)

    const tempLogin = await loginWithPassword('mia', 'temporary-reset-1')
    expect(tempLogin.response.status).toBe(200)
    expect(tempLogin.user?.mustChangePassword).toBe(true)
    const tempBlocked = await boardsRoute(apiRequest('/boards', { cookie: tempLogin.cookie }))
    expect(tempBlocked.status).toBe(403)
    expect((await tempBlocked.json()).code).toBe('must_change_password')

    const finalChange = await changePasswordRoute(
      apiRequest('/auth/change-password', {
        method: 'POST',
        cookie: tempLogin.cookie,
        body: { currentPassword: 'temporary-reset-1', newPassword: 'mia-final-password-1' },
      }),
    )
    expect(finalChange.status).toBe(200)
    const finalCookie = cookieFrom(finalChange)
    expect(await sessionStatus(tempLogin.cookie)).toBe(401)
    expect(await sessionStatus(finalCookie)).toBe(200)
  })

  it('rejects expired, tampered and wrong-sessionVersion tokens and rolls the cookie forward', async () => {
    const github = resetServerState()
    const [user] = await seedUsers(github, [{ id: 'user-exp', username: 'expi', password: 'expi-password-123' }])

    const expired = createSessionToken(
      { userId: user.id, sessionVersion: 1, now: Date.now() - SESSION_TTL_MS - 60_000 },
      TEST_SESSION_SECRET,
    )
    expect(await sessionStatus(`todo_session=${expired}`)).toBe(401)

    const wrongVersion = createSessionToken({ userId: user.id, sessionVersion: 9 }, TEST_SESSION_SECRET)
    expect(await sessionStatus(`todo_session=${wrongVersion}`)).toBe(401)

    const valid = createSessionToken({ userId: user.id, sessionVersion: 1 }, TEST_SESSION_SECRET)
    expect(await sessionStatus(`todo_session=${valid}`)).toBe(200)
    expect(await sessionStatus(`todo_session=${valid}tampered`)).toBe(401)
    expect(await sessionStatus(`todo_session=${valid.split('.')[0]}.AAAA`)).toBe(401)

    // A token minted two days ago has < 6 days left and gets a refreshed 7-day cookie.
    const older = createSessionToken(
      { userId: user.id, sessionVersion: 1, now: Date.now() - 2 * 24 * 60 * 60 * 1000 },
      TEST_SESSION_SECRET,
    )
    const rolled = await sessionRoute(apiRequest('/auth/session', { cookie: `todo_session=${older}` }))
    expect(rolled.status).toBe(200)
    const rolledHeader = setCookieHeader(rolled)
    expect(rolledHeader).toContain('Max-Age=604800')
    expect(rolledHeader).toContain('todo_session=')
    const rolledCookie = cookieFrom(rolled)
    expect(rolledCookie).not.toBe(`todo_session=${older}`)
    expect(await sessionStatus(rolledCookie)).toBe(200)

    // A fresh token keeps its original expiry; no redundant Set-Cookie is issued.
    const current = await sessionRoute(apiRequest('/auth/session', { cookie: `todo_session=${valid}` }))
    expect(current.status).toBe(200)
    expect(setCookieHeader(current)).toBe('')
  })
})
