import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase3-'));
  const dbPath = path.join(tempDir, 'tipstars.sqlite');
  const { app, db } = createTipstarsApp({
    dbPath,
    loginRateLimitMax: 100,
    authRateLimitMax: 100,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    db,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

async function apiJson(
  baseUrl: string,
  endpoint: string,
  init: RequestInit & { token?: string } = {}
) {
  const headers = new Headers(init.headers);
  if (init.token) {
    headers.set('Authorization', `Bearer ${init.token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${endpoint}`, { ...init, headers });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, body };
}

async function registerMember(
  baseUrl: string,
  opts: {
    fullName: string;
    username: string;
    email: string;
    accountType: 'supporter' | 'creator' | 'organisation';
    country?: string;
    organisationName?: string;
  }
) {
  const res = await apiJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: opts.fullName,
      username: opts.username,
      email: opts.email,
      password: 'Phase3Password!',
      country: opts.country || 'United Kingdom',
      accountType: opts.accountType,
      acceptTerms: true,
      acceptPrivacy: true,
      organisationName: opts.organisationName,
    }),
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.token as string,
    user: res.body.user as { id: string; username: string; accountType: string },
  };
}

test('Creator onboarding, permanent URLs, ownership permissions, archiving, and updates', async () => {
  const srv = await startTestServer();
  try {
    // 1. Supporter checks handle availability and completes onboarding -> upgrades to creator
    const alice = await registerMember(srv.baseUrl, {
      fullName: 'Alice Builder',
      username: 'alice_start',
      email: 'alice@example.com',
      accountType: 'supporter',
    });

    const takenCheck = await apiJson(
      srv.baseUrl,
      '/api/creators/check-username?username=alice_start',
      { token: alice.token }
    );
    assert.equal(takenCheck.status, 200);
    assert.equal(takenCheck.body.available, true);

    const badHandleCheck = await apiJson(srv.baseUrl, '/api/creators/check-username?username=x');
    assert.equal(badHandleCheck.body.available, false);

    const onboard = await apiJson(srv.baseUrl, '/api/creators/onboard', {
      method: 'POST',
      token: alice.token,
      body: JSON.stringify({
        displayName: 'Alice Builder Studio',
        username: 'alice_builds',
        bio: 'Building open diagnostics hardware and embedded telemetry kits.',
        category: 'technology',
        country: 'United Kingdom',
        location: 'Bristol',
        supportMessage: 'Every tip directly funds prototype PCB fabrication.',
        supportEnabled: true,
        publicSupportActivityEnabled: true,
        portfolio: [
          {
            id: 'p1',
            title: 'OpenScope v1',
            summary: 'Portable logic analyzer.',
            url: 'https://example.com/openscope',
          },
        ],
        socialLinks: {
          github: 'https://github.com/alicebuilds',
          website: 'https://alicebuilds.example.com',
        },
      }),
    });
    assert.equal(onboard.status, 201);
    const onboardedUser = onboard.body.user as { accountType: string; username: string };
    const onboardedCreator = onboard.body.creator as Record<string, unknown>;
    assert.equal(onboardedUser.accountType, 'creator');
    assert.equal(onboardedCreator.username, 'alice_builds');
    assert.equal(
      onboardedCreator.supportMessage,
      'Every tip directly funds prototype PCB fabrication.'
    );
    assert.equal(onboardedCreator.country, 'United Kingdom');

    // Public creator endpoint reflects persisted DB profile
    const publicProfile = await apiJson(srv.baseUrl, '/api/creators/alice_builds');
    assert.equal(publicProfile.status, 200);
    assert.equal(
      (publicProfile.body.creator as Record<string, unknown>).supportMessage,
      'Every tip directly funds prototype PCB fabrication.'
    );

    // 2. Publish project and verify ownership permissions
    const createdProj = await apiJson(srv.baseUrl, '/api/projects', {
      method: 'POST',
      token: alice.token,
      body: JSON.stringify({
        title: 'Solar Mesh Sensor',
        summary: 'Low-power LoRaWAN weather node',
        description: 'A resilient solar-powered environmental node built with open schematics.',
        category: 'innovation',
        images: ['https://example.com/solar-node.png'],
      }),
    });
    assert.equal(createdProj.status, 201);
    const projectSlug = (createdProj.body.project as { slug: string }).slug;

    // Another creator & a supporter cannot edit, archive, or post updates to Alice's project
    const bob = await registerMember(srv.baseUrl, {
      fullName: 'Bob Creator',
      username: 'bob_creator',
      email: 'bob@example.com',
      accountType: 'creator',
    });
    const carol = await registerMember(srv.baseUrl, {
      fullName: 'Carol Supporter',
      username: 'carol_supporter',
      email: 'carol@example.com',
      accountType: 'supporter',
    });

    for (const intruderToken of [bob.token, carol.token]) {
      const editDeny = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}`, {
        method: 'PATCH',
        token: intruderToken,
        body: JSON.stringify({ title: 'Hijacked Title' }),
      });
      assert.equal(editDeny.status, 403);

      const archiveDeny = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}/archive`, {
        method: 'PATCH',
        token: intruderToken,
        body: JSON.stringify({ archived: true }),
      });
      assert.equal(archiveDeny.status, 403);

      const updateDeny = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}/updates`, {
        method: 'POST',
        token: intruderToken,
        body: JSON.stringify({ title: 'Fake Update', body: 'Should be rejected' }),
      });
      assert.equal(updateDeny.status, 403);
    }

    // Owner edits project, posts update, archives, then restores
    const ownerEdit = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}`, {
      method: 'PATCH',
      token: alice.token,
      body: JSON.stringify({
        title: 'Solar Mesh Sensor v2',
        description: 'Updated LoRaWAN firmware and weatherproof enclosure blueprints.',
      }),
    });
    assert.equal(ownerEdit.status, 200);
    assert.equal((ownerEdit.body.project as { title: string }).title, 'Solar Mesh Sensor v2');

    const ownerUpdate = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}/updates`, {
      method: 'POST',
      token: alice.token,
      body: JSON.stringify({
        title: 'Field Test Passed',
        body: 'Ran 30 continuous days on battery reserve.',
      }),
    });
    assert.equal(ownerUpdate.status, 201);
    assert.equal(
      ((ownerUpdate.body.project as { updates: unknown[] }).updates || []).length,
      1
    );

    const ownerArchive = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}/archive`, {
      method: 'PATCH',
      token: alice.token,
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(ownerArchive.status, 200);
    assert.equal((ownerArchive.body.project as { status: string }).status, 'archived');

    // Archived project hidden from public discovery & unauthenticated detail page
    const publicProjects = await apiJson(srv.baseUrl, '/api/projects');
    assert.equal((publicProjects.body.projects as unknown[]).length, 0);

    const publicArchivedDetail = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}`);
    assert.equal(publicArchivedDetail.status, 404);

    // Owner still sees archived project in Creator Studio
    const studioProjects = await apiJson(srv.baseUrl, '/api/creators/me/projects', {
      token: alice.token,
    });
    assert.equal(studioProjects.status, 200);
    assert.equal((studioProjects.body.projects as unknown[]).length, 1);

    // Restore project
    const ownerRestore = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}/archive`, {
      method: 'PATCH',
      token: alice.token,
      body: JSON.stringify({ archived: false }),
    });
    assert.equal(ownerRestore.status, 200);
    assert.equal((ownerRestore.body.project as { status: string }).status, 'published');

    const restoredPublic = await apiJson(srv.baseUrl, `/api/projects/${projectSlug}`);
    assert.equal(restoredPublic.status, 200);
  } finally {
    await srv.close();
  }
});

test('Safe media uploads validate magic bytes, enforce auth, and serve securely', async () => {
  const srv = await startTestServer();
  try {
    const creator = await registerMember(srv.baseUrl, {
      fullName: 'Media Creator',
      username: 'media_creator',
      email: 'media@example.com',
      accountType: 'creator',
    });

    // Unauthenticated upload rejected
    const unauth = await apiJson(srv.baseUrl, '/api/media/upload', {
      method: 'POST',
      body: JSON.stringify({ dataBase64: 'iVBORw0KGgo=' }),
    });
    assert.equal(unauth.status, 401);

    // SVG / HTML script injection payload rejected with 415
    const svgPayload = Buffer.from('<svg onload="alert(1)"><script>evil()</script></svg>').toString(
      'base64'
    );
    const rejectedSvg = await apiJson(srv.baseUrl, '/api/media/upload', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({ dataBase64: `data:image/svg+xml;base64,${svgPayload}` }),
    });
    assert.equal(rejectedSvg.status, 415);

    // Valid PNG magic bytes accepted & served safely
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ]);
    const validUpload = await apiJson(srv.baseUrl, '/api/media/upload', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        dataBase64: `data:image/png;base64,${pngBytes.toString('base64')}`,
      }),
    });
    assert.equal(validUpload.status, 201);
    const mediaUrl = validUpload.body.url as string;
    assert.match(mediaUrl, /^\/api\/media\/[a-f0-9-]+\.png$/);

    const fetchRes = await fetch(`${srv.baseUrl}${mediaUrl}`);
    assert.equal(fetchRes.status, 200);
    assert.equal(fetchRes.headers.get('content-type'), 'image/png');
    assert.equal(fetchRes.headers.get('x-content-type-options'), 'nosniff');
    const fetchedBuf = Buffer.from(await fetchRes.arrayBuffer());
    assert.deepEqual(fetchedBuf, pngBytes);

    // Malicious filename rejected
    const badPath = await apiJson(srv.baseUrl, '/api/media/evil.svg');
    assert.equal(badPath.status, 400);
  } finally {
    await srv.close();
  }
});

test('Admin categories, featured creators, discovery sorting, organisations, and moderation workflows', async () => {
  const srv = await startTestServer();
  try {
    // Bootstrap administrator
    const adminBoot = await apiJson(srv.baseUrl, '/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Lead Admin',
        username: 'lead_admin',
        email: 'admin@example.com',
        password: 'AdminPassword123!',
      }),
    });
    assert.equal(adminBoot.status, 201);
    const adminToken = adminBoot.body.token as string;

    // Seeded categories include all 10 Phase 3 disciplines
    const catList = await apiJson(srv.baseUrl, '/api/categories');
    assert.equal(catList.status, 200);
    const seededCats = catList.body.categories as Array<{ id: string; name: string }>;
    assert.equal(seededCats.length, 10);
    assert.ok(seededCats.some((c) => c.name === 'Community development'));

    // Non-admin blocked from creating category
    const zed = await registerMember(srv.baseUrl, {
      fullName: 'Zed Builder',
      username: 'zed_builder',
      email: 'zed@example.com',
      accountType: 'creator',
      country: 'Canada',
    });
    const amy = await registerMember(srv.baseUrl, {
      fullName: 'Amy Maker',
      username: 'amy_maker',
      email: 'amy@example.com',
      accountType: 'creator',
      country: 'Germany',
    });

    const catDeny = await apiJson(srv.baseUrl, '/api/admin/categories', {
      method: 'POST',
      token: zed.token,
      body: JSON.stringify({ name: 'Robotics' }),
    });
    assert.equal(catDeny.status, 403);

    // Admin creates, updates, and disables a custom category
    const catCreate = await apiJson(srv.baseUrl, '/api/admin/categories', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        name: 'Clean Energy',
        shortLabel: 'Energy',
        description: 'Grid storage and micro-generation hardware.',
      }),
    });
    assert.equal(catCreate.status, 201);
    const cleanCatId = (catCreate.body.category as { id: string }).id;

    const catDisable = await apiJson(srv.baseUrl, `/api/admin/categories/${cleanCatId}`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(catDisable.status, 200);
    const publicCatsAfterDisable = (await apiJson(srv.baseUrl, '/api/categories')).body
      .categories as Array<{ id: string }>;
    assert.equal(
      publicCatsAfterDisable.some((c) => c.id === cleanCatId),
      false
    );

    // Discovery sorting (A-Z) & Admin featured toggle
    const sortedAz = await apiJson(srv.baseUrl, '/api/creators?sort=az');
    assert.equal(sortedAz.status, 200);
    const azNames = (sortedAz.body.creators as Array<{ displayName: string }>).map(
      (c) => c.displayName
    );
    assert.deepEqual(azNames, ['Amy Maker', 'Zed Builder']);

    const featureAmy = await apiJson(srv.baseUrl, '/api/admin/creators/amy_maker/feature', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ isFeatured: true, isTrending: true }),
    });
    assert.equal(featureAmy.status, 200);

    const featuredRes = await apiJson(srv.baseUrl, '/api/creators?tab=featured');
    assert.equal((featuredRes.body.creators as Array<{ username: string }>).length, 1);
    assert.equal(
      (featuredRes.body.creators as Array<{ username: string }>)[0].username,
      'amy_maker'
    );

    // Verified Organisation creation, profile update, team member assignment, and isolation
    const orgOwner = await registerMember(srv.baseUrl, {
      fullName: 'Org Director',
      username: 'org_director',
      email: 'director@org.example.com',
      accountType: 'organisation',
      organisationName: 'Civic Labs Guild',
    });

    const orgList = await apiJson(srv.baseUrl, '/api/org', { token: orgOwner.token });
    const orgId = (orgList.body.organisations as Array<{ id: string; slug: string }>)[0].id;
    const orgSlug = (orgList.body.organisations as Array<{ id: string; slug: string }>)[0].slug;

    // Assign Amy as manager; verify cross-org / non-member isolation for Zed
    const addMember = await apiJson(srv.baseUrl, `/api/org/${orgId}/members`, {
      method: 'POST',
      token: orgOwner.token,
      body: JSON.stringify({ identifier: 'amy_maker', memberRole: 'manager' }),
    });
    assert.equal(addMember.status, 201);
    assert.equal((addMember.body.members as unknown[]).length, 2);

    const zedOrgDeny = await apiJson(srv.baseUrl, `/api/org/${orgId}`, { token: zed.token });
    assert.equal(zedOrgDeny.status, 403);

    // Manager Amy updates verified organisation profile -> visible on public org endpoint
    const orgPatch = await apiJson(srv.baseUrl, `/api/org/${orgId}`, {
      method: 'PATCH',
      token: amy.token,
      body: JSON.stringify({
        description: 'Open civic infrastructure collective.',
        website: 'https://civiclabs.example.org',
      }),
    });
    assert.equal(orgPatch.status, 200);

    const orgPublic = await apiJson(srv.baseUrl, `/api/org/public/${orgSlug}`);
    assert.equal(orgPublic.status, 200);
    assert.equal(
      (orgPublic.body.organisation as { description: string }).description,
      'Open civic infrastructure collective.'
    );

    // Owner removes Amy from team
    const removeMember = await apiJson(
      srv.baseUrl,
      `/api/org/${orgId}/members/${amy.user.id}`,
      { method: 'DELETE', token: orgOwner.token }
    );
    assert.equal(removeMember.status, 200);
    assert.equal((removeMember.body.members as unknown[]).length, 1);

    // Moderation reporting & hide/restore workflow
    const reportRes = await apiJson(srv.baseUrl, '/api/reports', {
      method: 'POST',
      token: zed.token,
      body: JSON.stringify({
        targetType: 'creator',
        targetId: 'amy_maker',
        reason: 'Spam links',
        details: 'Investigate suspicious external URL.',
      }),
    });
    assert.equal(reportRes.status, 201);
    const reportId = (reportRes.body.report as { id: string }).id;

    // Non-admin blocked from viewing moderation queue
    const reportQueueDeny = await apiJson(srv.baseUrl, '/api/admin/reports', {
      token: zed.token,
    });
    assert.equal(reportQueueDeny.status, 403);

    // Admin hides reported creator via moderation action
    const hideAction = await apiJson(srv.baseUrl, `/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({
        status: 'resolved_action_taken',
        resolutionNotes: 'Temporarily hidden pending profile review.',
        hideTarget: true,
      }),
    });
    assert.equal(hideAction.status, 200);

    const amyHidden = await apiJson(srv.baseUrl, '/api/creators/amy_maker');
    assert.equal(amyHidden.status, 404);

    // Admin dismisses and restores creator
    const restoreAction = await apiJson(srv.baseUrl, `/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({
        status: 'dismissed',
        resolutionNotes: 'Link verified authentic.',
        hideTarget: false,
      }),
    });
    assert.equal(restoreAction.status, 200);

    const amyRestored = await apiJson(srv.baseUrl, '/api/creators/amy_maker');
    assert.equal(amyRestored.status, 200);
  } finally {
    await srv.close();
  }
});
